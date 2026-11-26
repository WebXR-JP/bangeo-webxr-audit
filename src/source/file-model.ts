import type * as t from "@babel/types";
import type { SourceLocation } from "../core/types.js";
import {
	type CallLike,
	type ClassNode,
	type FunctionNode,
	isCall,
	isClass,
	isFunction,
	lastSegment,
	memberKeyName,
	type Node,
	pathOf,
	stringValue,
	unwrap,
	unwrapAwait,
	walk,
} from "./ast.js";
import { jsxName } from "./jsx.js";
import { type ParsedFile, positionAt } from "./parse.js";

export interface ImportBinding {
	source: string;
	/** 取り込んだ名前。既定エクスポートは "default"、名前空間は "*"。 */
	imported: string;
	node: Node;
}

/** `three`、`three/addons/...`、CDN上のthree.module.jsなど、Three.js本体かアドオンを指すか。 */
export function isThreeSource(source: string): boolean {
	if (/^(three|super-three)($|\/)/.test(source)) return true;
	if (/(^|\/)three(@[^/]+)?\/(build|examples|src|addons)\//.test(source)) return true;
	return /(^|\/)three(\.module|\.webgpu|\.core)?(\.min)?\.js(\?|$)/.test(source);
}

const DIRECTIVE = /webxr-audit-disable(-next-line|-file)?(?:\s+([^*]*))?/;

export class FileModel {
	readonly path: string;
	readonly text: string;
	readonly parsed: ParsedFile;

	readonly imports = new Map<string, ImportBinding>();
	/** エクスポート名から宣言ノード、またはローカル名への対応 */
	readonly exportNodes = new Map<string, Node>();
	readonly exportLocals = new Map<string, string>();

	private readonly parents = new Map<Node, Node>();
	private readonly byType = new Map<string, Node[]>();
	private readonly assigned = new Map<string, Node[]>();
	private readonly functions = new Map<string, FunctionNode[]>();
	private readonly classes = new Map<string, ClassNode>();
	private readonly disabledLines = new Map<number, Set<string>>();
	private readonly disabledFile = new Set<string>();
	private callCache: CallLike[] | null = null;

	constructor(parsed: ParsedFile) {
		this.parsed = parsed;
		this.path = parsed.path;
		this.text = parsed.text;
		for (const root of parsed.roots) this.index(root);
		this.indexDirectives();
	}

	// ---- 索引づくり ----

	private index(root: Node): void {
		walk(root, (node, parent) => {
			if (parent) this.parents.set(node, parent);
			let list = this.byType.get(node.type);
			if (!list) {
				list = [];
				this.byType.set(node.type, list);
			}
			list.push(node);
			this.indexNode(node);
			return undefined;
		});
	}

	private addAssigned(path: string, value: Node | null | undefined): void {
		if (!value) return;
		let list = this.assigned.get(path);
		if (!list) {
			list = [];
			this.assigned.set(path, list);
		}
		list.push(value);
		const inner = unwrap(value);
		if (isFunction(inner)) this.addFunction(path, inner);
		if (isClass(inner)) this.classes.set(path, inner);
	}

	private addFunction(name: string, fn: FunctionNode): void {
		let list = this.functions.get(name);
		if (!list) {
			list = [];
			this.functions.set(name, list);
		}
		if (!list.includes(fn)) list.push(fn);
	}

	private indexNode(node: Node): void {
		switch (node.type) {
			case "ImportDeclaration": {
				if (node.importKind === "type") return;
				for (const specifier of node.specifiers) {
					if (specifier.type === "ImportSpecifier") {
						if (specifier.importKind === "type") continue;
						const imported =
							specifier.imported.type === "Identifier"
								? specifier.imported.name
								: specifier.imported.value;
						this.imports.set(specifier.local.name, {
							source: node.source.value,
							imported,
							node: specifier,
						});
					} else if (specifier.type === "ImportDefaultSpecifier") {
						this.imports.set(specifier.local.name, {
							source: node.source.value,
							imported: "default",
							node: specifier,
						});
					} else {
						this.imports.set(specifier.local.name, {
							source: node.source.value,
							imported: "*",
							node: specifier,
						});
					}
				}
				return;
			}
			case "VariableDeclarator": {
				this.indexDeclarator(node);
				return;
			}
			case "AssignmentExpression": {
				if (node.operator !== "=") return;
				const path = pathOf(node.left);
				if (path !== null) this.addAssigned(path, node.right);
				return;
			}
			case "FunctionDeclaration": {
				if (node.id) this.addFunction(node.id.name, node);
				return;
			}
			case "ClassDeclaration": {
				if (node.id) this.classes.set(node.id.name, node);
				return;
			}
			case "ClassProperty":
			case "ClassPrivateProperty": {
				if (node.static) return;
				const name = memberKeyName(node);
				if (name !== null && node.value) this.addAssigned(`this.${name}`, node.value);
				return;
			}
			case "ExportNamedDeclaration": {
				const declaration = node.declaration;
				if (declaration) {
					if (
						(declaration.type === "FunctionDeclaration" ||
							declaration.type === "ClassDeclaration") &&
						declaration.id
					) {
						this.exportNodes.set(declaration.id.name, declaration);
					} else if (declaration.type === "VariableDeclaration") {
						for (const declarator of declaration.declarations) {
							if (declarator.id.type === "Identifier") {
								this.exportNodes.set(declarator.id.name, declarator);
							}
						}
					}
				}
				if (!node.source) {
					for (const specifier of node.specifiers) {
						if (specifier.type !== "ExportSpecifier") continue;
						const exported =
							specifier.exported.type === "Identifier"
								? specifier.exported.name
								: specifier.exported.value;
						const local =
							specifier.local.type === "Identifier" ? specifier.local.name : specifier.local.value;
						this.exportLocals.set(exported, local);
					}
				}
				return;
			}
			case "ExportDefaultDeclaration": {
				const declaration = unwrap(node.declaration);
				if (!declaration) return;
				if (declaration.type === "Identifier") this.exportLocals.set("default", declaration.name);
				else this.exportNodes.set("default", declaration);
				return;
			}
			default:
				return;
		}
	}

	private indexDeclarator(node: t.VariableDeclarator): void {
		const init = node.init;
		if (node.id.type === "Identifier") {
			this.addAssigned(node.id.name, init);
			const source = init ? this.moduleSourceOf(init) : null;
			if (source !== null) {
				this.imports.set(node.id.name, { source, imported: "*", node });
			}
			return;
		}
		// const { VRButton } = require("...") / await import("...")
		if (node.id.type === "ObjectPattern" && init) {
			const source = this.moduleSourceOf(init);
			if (source === null) return;
			for (const property of node.id.properties) {
				if (property.type !== "ObjectProperty") continue;
				const key = property.key;
				const value = property.value;
				if (key.type === "Identifier" && value.type === "Identifier") {
					this.imports.set(value.name, { source, imported: key.name, node: property });
				}
			}
		}
	}

	/** `require("x")` と `await import("x")` のモジュール名。 */
	private moduleSourceOf(init: Node): string | null {
		const inner = unwrapAwait(init);
		if (!inner) return null;
		if (inner.type === "CallExpression") {
			const callee = unwrap(inner.callee);
			if (callee?.type === "Identifier" && callee.name === "require") {
				return stringValue(inner.arguments[0]);
			}
			if (callee?.type === "Import") return stringValue(inner.arguments[0]);
		}
		if (inner.type === "ImportExpression") return stringValue(inner.source);
		return null;
	}

	private indexDirectives(): void {
		for (const comment of this.parsed.comments) {
			const match = DIRECTIVE.exec(comment.value);
			if (!match) continue;
			const rules = (match[2] ?? "")
				.split(/[\s,]+/)
				.map((rule) => rule.trim())
				.filter((rule) => rule !== "" && rule !== "--");
			const targets = rules.length > 0 ? rules : ["*"];
			if (match[1] === "-next-line") {
				const line = positionAt(this.parsed.lineStarts, comment.end).line + 1;
				let set = this.disabledLines.get(line);
				if (!set) {
					set = new Set();
					this.disabledLines.set(line, set);
				}
				for (const target of targets) set.add(target);
			} else {
				for (const target of targets) this.disabledFile.add(target);
			}
		}
	}

	// ---- 参照 ----

	nodes<K extends Node["type"]>(type: K): Array<Extract<Node, { type: K }>> {
		return (this.byType.get(type) ?? []) as Array<Extract<Node, { type: K }>>;
	}

	/** `a()` と `a?.()` の両方。 */
	get calls(): CallLike[] {
		if (!this.callCache) {
			this.callCache = [
				...this.nodes("CallExpression"),
				...this.nodes("OptionalCallExpression"),
			].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
		}
		return this.callCache;
	}

	parentOf(node: Node): Node | null {
		return this.parents.get(node) ?? null;
	}

	*ancestorsOf(node: Node): Generator<Node> {
		let current = this.parents.get(node);
		while (current) {
			yield current;
			current = this.parents.get(current);
		}
	}

	enclosingFunction(node: Node): FunctionNode | null {
		for (const ancestor of this.ancestorsOf(node)) {
			if (isFunction(ancestor)) return ancestor;
		}
		return null;
	}

	enclosingClass(node: Node): ClassNode | null {
		for (const ancestor of this.ancestorsOf(node)) {
			if (isClass(ancestor)) return ancestor;
		}
		return null;
	}

	/** ブロックやプログラム直下に並ぶ文のうち、nodeを含むもの。 */
	enclosingStatement(node: Node): Node | null {
		let current: Node = node;
		for (const ancestor of this.ancestorsOf(node)) {
			if (
				ancestor.type === "BlockStatement" ||
				ancestor.type === "Program" ||
				ancestor.type === "StaticBlock" ||
				ancestor.type === "SwitchCase"
			) {
				return current;
			}
			current = ancestor;
		}
		return null;
	}

	location(node: { start?: number | null; end?: number | null }): SourceLocation {
		const start = node.start ?? 0;
		const end = node.end ?? start;
		const from = positionAt(this.parsed.lineStarts, start);
		const to = positionAt(this.parsed.lineStarts, end);
		return {
			file: this.path,
			line: from.line,
			column: from.column,
			endLine: to.line,
			endColumn: to.column,
		};
	}

	lineOf(offset: number): number {
		return positionAt(this.parsed.lineStarts, offset).line;
	}

	textOf(node: { start?: number | null; end?: number | null }): string {
		return this.text.slice(node.start ?? 0, node.end ?? 0);
	}

	isDisabled(ruleId: string, line: number): boolean {
		if (this.disabledFile.has("*") || this.disabledFile.has(ruleId)) return true;
		const set = this.disabledLines.get(line);
		return !!set && (set.has("*") || set.has(ruleId));
	}

	// ---- 名前の解決 ----

	/**
	 * 参照を正規化した名前にする。
	 * `THREE.WebGLRenderer` も `import { WebGLRenderer as R }` の `R` も "WebGLRenderer" になる。
	 */
	canonical(node: Node | null | undefined): string | null {
		const path = pathOf(node);
		return path === null ? null : this.canonicalPath(path);
	}

	canonicalPath(path: string): string {
		const dot = path.indexOf(".");
		const head = dot === -1 ? path : path.slice(0, dot);
		const rest = dot === -1 ? "" : path.slice(dot + 1);
		const binding = this.imports.get(head);
		if (binding) {
			if (binding.imported === "*" || binding.imported === "default") {
				// 名前空間の取り込みは外す（THREE.Foo → Foo）
				if (isThreeSource(binding.source) && rest !== "") return rest;
				return path;
			}
			return rest === "" ? binding.imported : `${binding.imported}.${rest}`;
		}
		// <script src>で読み込んだグローバルのTHREE
		if (head === "THREE" && rest !== "") return rest;
		return path;
	}

	/** `new X(...)` のクラス名（名前空間と別名を解決したもの）。 */
	className(node: t.NewExpression): string | null {
		const name = this.canonical(node.callee);
		return name === null ? null : lastSegment(name);
	}

	/** その参照に代入される値（宣言の初期値、代入の右辺、クラスフィールドの初期値）。 */
	valuesOf(path: string): Node[] {
		const values = this.assigned.get(path) ?? [];
		const out: Node[] = [];
		for (const value of values) {
			const inner = unwrapAwait(value);
			if (inner) out.push(inner);
		}
		return out;
	}

	/** 条件に合う値が代入される参照の一覧。 */
	pathsAssigned(predicate: (value: Node) => boolean): Set<string> {
		const out = new Set<string>();
		for (const [path, values] of this.assigned) {
			for (const value of values) {
				const inner = unwrapAwait(value);
				if (inner && predicate(inner)) {
					out.add(path);
					break;
				}
			}
		}
		return out;
	}

	/** そのクラスを `new` した値が入る参照の一覧。 */
	pathsConstructed(matches: (className: string) => boolean): Set<string> {
		return this.pathsAssigned((value) => {
			if (value.type !== "NewExpression") return false;
			const name = this.className(value);
			return name !== null && matches(name);
		});
	}

	functionsNamed(name: string): FunctionNode[] {
		return this.functions.get(name) ?? [];
	}

	classNamed(name: string): ClassNode | null {
		return this.classes.get(name) ?? null;
	}

	exportedNode(name: string): Node | null {
		const direct = this.exportNodes.get(name);
		if (direct) return direct;
		const local = this.exportLocals.get(name);
		if (!local) return null;
		const fn = this.functionsNamed(local)[0];
		if (fn) return fn;
		return this.classNamed(local);
	}

	exportedFunction(name: string): FunctionNode | null {
		const node = this.exportedNode(name);
		if (!node) return null;
		if (isFunction(node)) return node;
		if (node.type === "VariableDeclarator") {
			const init = unwrap(node.init);
			return isFunction(init) ? init : null;
		}
		return null;
	}

	exportedClass(name: string): ClassNode | null {
		const node = this.exportedNode(name);
		if (!node) return null;
		if (isClass(node)) return node;
		if (node.type === "VariableDeclarator") {
			const init = unwrap(node.init);
			return isClass(init) ? init : null;
		}
		return null;
	}

	/** クラス本体からメソッド、または関数を値に持つフィールドを探す。 */
	findMethod(classNode: ClassNode, name: string): FunctionNode | null {
		for (const member of classNode.body.body) {
			if (member.type === "ClassMethod" || member.type === "ClassPrivateMethod") {
				if (member.kind !== "method") continue;
				if (memberKeyName(member) === name) return member;
			} else if (member.type === "ClassProperty" || member.type === "ClassPrivateProperty") {
				if (memberKeyName(member) !== name) continue;
				const value = unwrap(member.value);
				if (isFunction(value)) return value;
			}
		}
		return null;
	}

	/** nodeがrootの内側（root自身を含む）にあるか。 */
	contains(root: Node, node: Node): boolean {
		if (root === node) return true;
		for (const ancestor of this.ancestorsOf(node)) {
			if (ancestor === root) return true;
		}
		return false;
	}

	usesThree(): boolean {
		for (const binding of this.imports.values()) {
			if (isThreeSource(binding.source)) return true;
		}
		const markup = this.parsed.markup;
		if (markup) {
			if (
				markup.importMap &&
				Object.keys(markup.importMap).some((key) => /^three($|\/)/.test(key))
			) {
				return true;
			}
			if (markup.scriptSources.some((source) => isThreeSource(source))) return true;
		}
		for (const node of this.nodes("MemberExpression")) {
			const object = unwrap(node.object);
			if (object?.type === "Identifier" && object.name === "THREE") return true;
		}
		return false;
	}

	usesModule(matches: (source: string) => boolean): boolean {
		for (const binding of this.imports.values()) {
			if (matches(binding.source)) return true;
		}
		return false;
	}

	/** そのモジュールから取り込んだ名前（別名ではなく元の名前）の一覧。 */
	importedNames(matches: (source: string) => boolean): Map<string, ImportBinding> {
		const out = new Map<string, ImportBinding>();
		for (const binding of this.imports.values()) {
			if (matches(binding.source) && !out.has(binding.imported)) out.set(binding.imported, binding);
		}
		return out;
	}

	/** 呼び出しのうち、正規化した呼び出し先が一致するもの。 */
	callsTo(matches: (canonicalCallee: string) => boolean): CallLike[] {
		const out: CallLike[] = [];
		for (const call of this.calls) {
			const name = this.canonical(call.callee);
			if (name !== null && matches(name)) out.push(call);
		}
		return out;
	}

	/** 参照の先頭の識別子が取り込みなら、その取り込み元のモジュール名。 */
	sourceOf(node: Node | null | undefined): string | null {
		const path = pathOf(node);
		if (path === null) return null;
		const head = path.split(".")[0] as string;
		return this.imports.get(head)?.source ?? null;
	}

	/** そのモジュールから、指定した名前のどれかを取り込んでいるか。 */
	importsAny(matches: (source: string) => boolean, names: ReadonlySet<string>): boolean {
		for (const binding of this.imports.values()) {
			if (names.has(binding.imported) && matches(binding.source)) return true;
		}
		return false;
	}

	// ---- JSX ----

	/** JSX要素が指すコンポーネント。別名を解決した名前と、取り込み元のモジュール。 */
	componentOf(element: t.JSXElement): { name: string; source: string | null } {
		const path = jsxName(element);
		const dot = path.indexOf(".");
		const head = dot === -1 ? path : path.slice(0, dot);
		const rest = dot === -1 ? "" : path.slice(dot + 1);
		const binding = this.imports.get(head);
		if (!binding) return { name: path, source: null };
		if (binding.imported === "*") {
			return { name: rest === "" ? path : rest, source: binding.source };
		}
		if (binding.imported === "default") return { name: path, source: binding.source };
		return {
			name: rest === "" ? binding.imported : `${binding.imported}.${rest}`,
			source: binding.source,
		};
	}

	/** 条件に合うコンポーネントのJSX要素。 */
	jsxElements(matches: (name: string, source: string | null) => boolean): t.JSXElement[] {
		const out: t.JSXElement[] = [];
		for (const element of this.nodes("JSXElement")) {
			const component = this.componentOf(element);
			if (matches(component.name, component.source)) out.push(element);
		}
		return out;
	}

	/** nodeを囲むJSX要素を、内側から順に返す。 */
	*jsxAncestorsOf(node: Node): Generator<t.JSXElement> {
		for (const ancestor of this.ancestorsOf(node)) {
			if (ancestor.type === "JSXElement") yield ancestor;
		}
	}

	/** `xxx.method(...)` の形で、メソッド名が一致する呼び出し。 */
	methodCalls(...names: string[]): CallLike[] {
		const wanted = new Set(names);
		const out: CallLike[] = [];
		for (const call of this.calls) {
			const callee = unwrap(call.callee);
			if (!callee) continue;
			if (callee.type === "MemberExpression" || callee.type === "OptionalMemberExpression") {
				const property = callee.property;
				if (!callee.computed && property.type === "Identifier" && wanted.has(property.name))
					out.push(call);
			}
		}
		return out;
	}

	isCallArgument(node: Node): CallLike | null {
		const parent = this.parentOf(node);
		if (isCall(parent) && (parent.arguments as Node[]).includes(node)) return parent;
		return null;
	}
}
