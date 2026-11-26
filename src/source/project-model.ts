import type * as t from "@babel/types";
import {
	booleanValue,
	type CallLike,
	type ClassNode,
	calleePath,
	type FunctionNode,
	hasSpread,
	isCall,
	isFunction,
	lastSegment,
	methodCall,
	type Node,
	objectProperty,
	objectPropertyValue,
	pathOf,
	stringArray,
	stringValue,
	unwrap,
} from "./ast.js";
import { FileModel } from "./file-model.js";
import { parseSourceFile } from "./parse.js";
import { R3FModel } from "./r3f.js";

export interface ProjectEnvironment {
	/** node_modules にある three のバージョン。なければ package.json の指定。 */
	threeVersion?: string | null;
	/** インストール済みの VRButton が既定で hand-tracking を要求するか。不明なら null。 */
	vrButtonRequestsHandTracking?: boolean | null;
	/** @react-three/fiber のバージョン。なければ package.json の指定。 */
	fiberVersion?: string | null;
	/** @react-three/xr のバージョン。なければ package.json の指定。 */
	reactXrVersion?: string | null;
}

export type SessionMode = "immersive-vr" | "immersive-ar" | "inline" | "unknown";

export interface SessionInit {
	/** 呼び出しに書かれた引数。省略されていれば null。 */
	argument: Node | null;
	/** 引数から辿れたオブジェクトリテラル。辿れなければ null。 */
	object: t.ObjectExpression | null;
	/** 要求する機能を静的に確定できたか。 */
	known: boolean;
	required: string[];
	optional: string[];
}

export type EntryKind = "VRButton" | "ARButton" | "XRButton" | "requestSession" | "offerSession";

export interface XrEntry {
	kind: EntryKind;
	file: FileModel;
	call: CallLike;
	modes: SessionMode[];
	init: SessionInit;
}

/** useFrame はReact Three Fiberの毎フレームの処理。R3FがXRのフレームでも呼び出す。 */
export type LoopKind = "setAnimationLoop" | "raf" | "xr-raf" | "useFrame";

export interface LoopRoot {
	fn: FunctionNode;
	file: FileModel;
	kind: LoopKind;
	/** setAnimationLoop / requestAnimationFrame の呼び出し */
	site: CallLike;
	siteFile: FileModel;
}

export interface Reach {
	fn: FunctionNode;
	file: FileModel;
	/** ループから条件分岐を挟まずに毎フレーム呼ばれるか。 */
	unconditional: boolean;
	kinds: Set<LoopKind>;
}

export interface ResolvedFunction {
	fn: FunctionNode;
	file: FileModel;
}

export interface Site<T extends Node = Node> {
	file: FileModel;
	node: T;
}

/** 後から非同期に呼ばれるコールバックを受け取る関数。ここに渡した関数は呼び出し元の一部として扱わない。 */
const DEFERRED_CALLEES = new Set([
	"addEventListener",
	"removeEventListener",
	"then",
	"catch",
	"finally",
	"setTimeout",
	"setInterval",
	"requestAnimationFrame",
	"setAnimationLoop",
	"requestIdleCallback",
	"queueMicrotask",
	"on",
	"once",
	"addListener",
	"subscribe",
	"load",
	"loadAsync",
	"parse",
	"observe",
	// Reactのフック。渡した関数は、描画のあとや毎フレームなど別のタイミングで呼ばれる
	"useFrame",
	"useEffect",
	"useLayoutEffect",
	"useInsertionEffect",
	"useCallback",
	"useImperativeHandle",
]);

const WINDOW_RAF = new Set([
	"requestAnimationFrame",
	"window.requestAnimationFrame",
	"self.requestAnimationFrame",
	"globalThis.requestAnimationFrame",
]);

const ENTRY_LIBRARIES = /^(xr-gatekeeper|@xr-gatekeeper\/|@pmndrs\/xr|@react-three\/xr|@iwsdk\/)/;
const MODULE_EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs"];

function dirname(path: string): string {
	const index = path.lastIndexOf("/");
	return index === -1 ? "" : path.slice(0, index);
}

function joinPath(base: string, relative: string): string {
	const parts = base === "" ? [] : base.split("/");
	for (const part of relative.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") parts.pop();
		else parts.push(part);
	}
	return parts.join("/");
}

export class ProjectModel {
	readonly files: FileModel[];
	readonly environment: ProjectEnvironment;
	private readonly byPath = new Map<string, FileModel>();
	private cache = new Map<string, unknown>();

	constructor(files: FileModel[], environment: ProjectEnvironment = {}) {
		this.files = files;
		this.environment = environment;
		for (const file of files) this.byPath.set(file.path, file);
	}

	static fromSources(
		sources: Array<{ path: string; text: string }>,
		environment: ProjectEnvironment = {},
	): ProjectModel {
		return new ProjectModel(
			sources.map((source) => new FileModel(parseSourceFile(source.path, source.text))),
			environment,
		);
	}

	private memo<T>(key: string, compute: () => T): T {
		if (!this.cache.has(key)) this.cache.set(key, compute());
		return this.cache.get(key) as T;
	}

	// ---- 何を使っているか ----

	/** Three.jsを使っているか。React Three FiberもThree.jsの上に作られているので含める。 */
	get usesThree(): boolean {
		return this.memo(
			"usesThree",
			() => this.files.some((file) => file.usesThree()) || this.usesR3F,
		);
	}

	/** React Three Fiber と @react-three/xr の使い方。 */
	get r3f(): R3FModel {
		return this.memo("r3f", () => new R3FModel(this));
	}

	get usesR3F(): boolean {
		return this.r3f.usesFiber || this.r3f.usesReactXr;
	}

	/**
	 * レンダラーをReact Three Fiberの `<Canvas>` が管理しているか。
	 * R3Fはセッションの開始に合わせて xr.enabled と描画ループを自分で切り替える。
	 */
	get rendererManagedByR3F(): boolean {
		return this.r3f.canvases.length > 0;
	}

	/**
	 * XRセッションを、React Three Fiberの `<Canvas>` だけで扱っているか。
	 * このとき、素のThree.jsで別に作ったレンダラーやカメラ（プレビュー用など）はXRに関係しない。
	 */
	get xrOnlyOnR3F(): boolean {
		return (
			this.rendererManagedByR3F &&
			this.r3f.usesReactXr &&
			this.xrEnabledSites.length === 0 &&
			this.setSessionCalls.length === 0 &&
			!this.entries.some(
				(entry) =>
					entry.kind === "VRButton" || entry.kind === "ARButton" || entry.kind === "XRButton",
			)
		);
	}

	/**
	 * そのループが、XRセッション中にも回るか。
	 * XRをR3Fだけで扱う構成では、window.requestAnimationFrame のループは別のレンダラーのもので、
	 * セッション中は止まっている。
	 */
	loopRunsInXr(reach: Reach): boolean {
		if (!this.xrOnlyOnR3F) return true;
		return (
			reach.kinds.has("useFrame") ||
			reach.kinds.has("setAnimationLoop") ||
			reach.kinds.has("xr-raf")
		);
	}

	/** `new WebGLRenderer()` や `new EffectComposer()` で作った、R3Fの管理外の描画先か。 */
	isStandaloneRenderTarget(path: string | null): boolean {
		return path !== null && (this.rendererPaths.has(path) || this.composerPaths.has(path));
	}

	/** `renderer.xr.enabled = true` の箇所。 */
	get xrEnabledSites(): Site<t.AssignmentExpression>[] {
		return this.memo("xrEnabled", () => {
			const out: Site<t.AssignmentExpression>[] = [];
			for (const file of this.files) {
				for (const node of file.nodes("AssignmentExpression")) {
					if (node.operator !== "=") continue;
					const path = pathOf(node.left);
					if (path === null || !/(^|\.)xr\.enabled$/.test(path)) continue;
					if (booleanValue(node.right) === false) continue;
					if (this.restoresXrEnabled(file, node.right)) continue;
					out.push({ file, node });
				}
			}
			return out;
		});
	}

	/**
	 * 退避しておいた値を戻しているだけか。
	 * 別の描画先に描くあいだだけXRを切る書き方（`const was = gl.xr.enabled; gl.xr.enabled = false; …;
	 * gl.xr.enabled = was;`）は、XRを有効にする指定ではない。セッションを外側が開始するワールドにもある。
	 */
	private restoresXrEnabled(file: FileModel, value: Node): boolean {
		const saved = pathOf(value);
		if (saved === null) return false;
		const values = file.valuesOf(saved);
		return (
			values.length > 0 &&
			values.every((initial) => /(^|\.)xr\.enabled$/.test(pathOf(initial) ?? ""))
		);
	}

	get xrEnabled(): boolean {
		return this.xrEnabledSites.length > 0;
	}

	get entries(): XrEntry[] {
		return this.memo("entries", () => {
			const out: XrEntry[] = [];
			for (const file of this.files) {
				for (const call of file.calls) {
					const name = file.canonical(call.callee);
					if (name === null) continue;
					const args = call.arguments as Node[];
					if (name === "VRButton.createButton") {
						out.push({
							kind: "VRButton",
							file,
							call,
							modes: ["immersive-vr"],
							init: this.sessionInit(file, args[1]),
						});
					} else if (name === "ARButton.createButton") {
						out.push({
							kind: "ARButton",
							file,
							call,
							modes: ["immersive-ar"],
							init: this.sessionInit(file, args[1]),
						});
					} else if (name === "XRButton.createButton") {
						out.push({
							kind: "XRButton",
							file,
							call,
							modes: ["immersive-ar", "immersive-vr"],
							init: this.sessionInit(file, args[1]),
						});
					} else if (/(^|\.)xr\.(requestSession|offerSession)$/.test(name)) {
						const kind: EntryKind = name.endsWith("offerSession")
							? "offerSession"
							: "requestSession";
						out.push({
							kind,
							file,
							call,
							modes: [this.sessionMode(file, args[0])],
							init: this.sessionInit(file, args[1]),
						});
					}
				}
			}
			return out;
		});
	}

	private sessionMode(file: FileModel, argument: Node | undefined): SessionMode {
		let value = stringValue(argument);
		if (value === null) {
			const path = pathOf(argument);
			if (path !== null) {
				const values = file.valuesOf(path).map((node) => stringValue(node));
				if (values.length === 1 && typeof values[0] === "string") value = values[0];
			}
		}
		if (value === "immersive-vr" || value === "immersive-ar" || value === "inline") return value;
		return "unknown";
	}

	/** セッション初期化オプションから、要求する機能を読み取る。 */
	sessionInit(file: FileModel, argument: Node | undefined | null): SessionInit {
		const arg = unwrap(argument);
		if (!arg) return { argument: null, object: null, known: true, required: [], optional: [] };
		let object: t.ObjectExpression | null = null;
		let variable: string | null = null;
		if (arg.type === "ObjectExpression") {
			object = arg;
		} else {
			variable = pathOf(arg);
			if (variable !== null) {
				const values = file.valuesOf(variable);
				const only = values.length === 1 ? values[0] : null;
				if (only && only.type === "ObjectExpression") object = only;
			}
		}
		if (!object) return { argument: arg, object: null, known: false, required: [], optional: [] };

		let known = !hasSpread(object);
		const read = (name: string): string[] => {
			const property = objectProperty(object, name);
			if (!property) return [];
			if (property.type !== "ObjectProperty") {
				known = false;
				return [];
			}
			const values = stringArray(property.value);
			if (values === null) {
				known = false;
				return [];
			}
			return values;
		};
		const required = read("requiredFeatures");
		const optional = read("optionalFeatures");

		// sessionInit.optionalFeatures.push("hand-tracking") のような後からの追加
		if (variable !== null) {
			for (const call of file.methodCalls("push")) {
				const target = pathOf(methodCall(call)?.object);
				if (target !== `${variable}.optionalFeatures` && target !== `${variable}.requiredFeatures`)
					continue;
				for (const pushed of call.arguments as Node[]) {
					const value = stringValue(pushed);
					if (value === null) known = false;
					else if (target.endsWith("optionalFeatures")) optional.push(value);
					else required.push(value);
				}
			}
		}
		return { argument: arg, object, known, required, optional };
	}

	/** `renderer.xr.setSession(session)` の箇所。 */
	get setSessionCalls(): Site<CallLike>[] {
		return this.memo("setSession", () => {
			const out: Site<CallLike>[] = [];
			for (const file of this.files) {
				for (const call of file.methodCalls("setSession")) {
					const object = pathOf(methodCall(call)?.object);
					if (object !== null && /(^|\.)xr$/.test(object)) out.push({ file, node: call });
				}
			}
			return out;
		});
	}

	/** XRへの入り口を自前で持つライブラリ（xr-gatekeeperなど）の取り込み。 */
	get entryLibraries(): string[] {
		return this.memo("entryLibraries", () => {
			const found = new Set<string>();
			for (const file of this.files) {
				for (const binding of file.imports.values()) {
					if (ENTRY_LIBRARIES.test(binding.source)) found.add(binding.source);
				}
			}
			return [...found];
		});
	}

	get hasEntry(): boolean {
		return (
			this.entries.length > 0 ||
			this.setSessionCalls.length > 0 ||
			this.entryLibraries.length > 0 ||
			this.r3f.entries.length > 0
		);
	}

	/** WebXRを使う意図がコードから読み取れるか。 */
	get usesXr(): boolean {
		return this.xrEnabled || this.hasEntry || this.r3f.providers.length > 0;
	}

	get modes(): Set<SessionMode> {
		return this.memo("modes", () => {
			const modes = new Set<SessionMode>();
			for (const entry of this.entries) for (const mode of entry.modes) modes.add(mode);
			for (const entry of this.r3f.entries) for (const mode of entry.modes) modes.add(mode);
			return modes;
		});
	}

	/** 没入型VRに入れる可能性があるか。入り口が特定できないときは VR を想定する。 */
	get offersVR(): boolean {
		if (this.entries.length === 0 && this.r3f.entries.length === 0) return this.usesXr;
		return this.modes.has("immersive-vr") || this.modes.has("unknown");
	}

	get offersAR(): boolean {
		return this.modes.has("immersive-ar");
	}

	/** Three.jsが要求する参照空間の種類。指定がなければ既定の local-floor。 */
	get referenceSpaceTypes(): Set<string> {
		return this.memo("referenceSpaceTypes", () => {
			const types = new Set<string>();
			let unknown = false;
			for (const file of this.files) {
				for (const call of file.methodCalls("setReferenceSpaceType")) {
					const value = stringValue((call.arguments as Node[])[0]);
					if (value === null) unknown = true;
					else types.add(value);
				}
			}
			if (types.size === 0 && !unknown) types.add("local-floor");
			return types;
		});
	}

	// ---- オブジェクトの特定 ----

	private constructedPaths(key: string, matches: (className: string) => boolean): Set<string> {
		return this.memo(`constructed:${key}`, () => {
			const out = new Set<string>();
			for (const file of this.files) {
				for (const path of file.pathsConstructed(matches)) out.add(path);
			}
			return out;
		});
	}

	get rendererPaths(): Set<string> {
		return this.constructedPaths("renderer", (name) =>
			/^(WebGL|WebGPU|WebGL1)Renderer$/.test(name),
		);
	}

	isRendererPath(path: string | null): boolean {
		if (path === null) return false;
		if (this.rendererPaths.has(path)) return true;
		const name = lastSegment(path);
		return /renderer$/i.test(name) || name === "gl";
	}

	get composerPaths(): Set<string> {
		return this.constructedPaths("composer", (name) => name === "EffectComposer");
	}

	isComposerPath(path: string | null): boolean {
		if (path === null) return false;
		return this.composerPaths.has(path) || /composer$/i.test(lastSegment(path));
	}

	get cameraPaths(): Set<string> {
		return this.constructedPaths("camera", (name) => name === "PerspectiveCamera");
	}

	isCameraPath(path: string | null): boolean {
		if (path === null) return false;
		if (/(^|\.)shadow\.camera$/.test(path)) return false;
		if (this.cameraPaths.has(path)) return true;
		// Reactのrefは `cameraRef.current` の形で参照する
		const name = lastSegment(path.replace(/\.current$/, ""));
		return /camera(ref)?$/i.test(name);
	}

	get scenePaths(): Set<string> {
		return this.constructedPaths("scene", (name) => name === "Scene");
	}

	isScenePath(path: string | null): boolean {
		if (path === null) return false;
		return this.scenePaths.has(path) || /scene$/i.test(lastSegment(path));
	}

	/** カメラを子に持つオブジェクト（カメラリグ）。`rig.add(camera)` から見つける。 */
	get rigPaths(): Set<string> {
		return this.memo("rigs", () => {
			const rigs = new Set<string>(this.r3f.rigPaths);
			for (let pass = 0; pass < 3; pass += 1) {
				let changed = false;
				for (const file of this.files) {
					for (const call of file.methodCalls("add", "attach")) {
						const parent = pathOf(methodCall(call)?.object);
						if (parent === null || this.isScenePath(parent) || rigs.has(parent)) continue;
						if (this.isCameraPath(parent)) continue;
						const holdsCamera = (call.arguments as Node[]).some((argument) => {
							const child = pathOf(argument);
							return child !== null && (this.isCameraPath(child) || rigs.has(child));
						});
						if (holdsCamera) {
							rigs.add(parent);
							changed = true;
						}
					}
				}
				if (!changed) break;
			}
			return rigs;
		});
	}

	/** カメラがリグの子になっているか。 */
	cameraHasRig(cameraPath: string): boolean {
		for (const file of this.files) {
			for (const call of file.methodCalls("add", "attach")) {
				const parent = pathOf(methodCall(call)?.object);
				if (parent === null || this.isScenePath(parent)) continue;
				if ((call.arguments as Node[]).some((argument) => pathOf(argument) === cameraPath))
					return true;
			}
		}
		return false;
	}

	// ---- モジュールと関数の解決 ----

	resolveModule(from: FileModel, specifier: string): FileModel | null {
		if (!specifier.startsWith(".")) return null;
		const base = joinPath(dirname(from.path), specifier);
		const candidates = [base];
		const withoutJs = base.replace(/\.(m?js|jsx)$/, "");
		if (withoutJs !== base) {
			for (const extension of MODULE_EXTENSIONS) candidates.push(withoutJs + extension);
		}
		for (const extension of MODULE_EXTENSIONS) candidates.push(base + extension);
		for (const extension of MODULE_EXTENSIONS) candidates.push(`${base}/index${extension}`);
		for (const candidate of candidates) {
			const file = this.byPath.get(candidate);
			if (file) return file;
		}
		return null;
	}

	resolveFunction(
		file: FileModel,
		expression: Node | null | undefined,
		depth = 0,
	): ResolvedFunction | null {
		const node = unwrap(expression);
		if (!node || depth > 6) return null;
		if (isFunction(node)) return { fn: node, file };
		if (isCall(node)) {
			const method = methodCall(node);
			if (method && method.name === "bind")
				return this.resolveFunction(file, method.object, depth + 1);
			// useCallback(fn, deps) は fn そのものを返す
			if (lastSegment(calleePath(node) ?? "") === "useCallback")
				return this.resolveFunction(file, (node.arguments as Node[])[0], depth + 1);
			return null;
		}
		const path = pathOf(node);
		if (path === null) return null;
		return this.resolveFunctionPath(file, path, node, depth);
	}

	private resolveFunctionPath(
		file: FileModel,
		path: string,
		at: Node,
		depth: number,
	): ResolvedFunction | null {
		const dot = path.lastIndexOf(".");
		if (dot === -1) {
			const local = this.nearestFunction(file, file.functionsNamed(path), at);
			if (local) return { fn: local, file };
			for (const value of file.valuesOf(path)) {
				if (isFunction(value)) continue;
				const resolved = this.resolveFunction(file, value, depth + 1);
				if (resolved) return resolved;
			}
			const binding = file.imports.get(path);
			if (binding) {
				const target = this.resolveModule(file, binding.source);
				const fn = target?.exportedFunction(binding.imported);
				if (target && fn) return { fn, file: target };
			}
			return null;
		}

		const objectPath = path.slice(0, dot);
		const name = path.slice(dot + 1);

		if (objectPath === "this") {
			const classNode = file.enclosingClass(at);
			if (classNode) {
				const method = this.findMethodDeep(file, classNode, name, 0);
				if (method) return method;
			}
			const objectMethod = this.siblingObjectMethod(file, at, name);
			if (objectMethod) return { fn: objectMethod, file };
		} else {
			for (const value of file.valuesOf(objectPath)) {
				if (value.type === "NewExpression") {
					const resolvedClass = this.resolveClass(file, value.callee);
					if (resolvedClass) {
						const method = this.findMethodDeep(resolvedClass.file, resolvedClass.node, name, 0);
						if (method) return method;
					}
				} else if (value.type === "ObjectExpression") {
					const fn = this.objectMember(value, name);
					if (fn) return { fn, file };
				}
			}
			const binding = file.imports.get(objectPath);
			if (binding && binding.imported === "*") {
				const target = this.resolveModule(file, binding.source);
				const fn = target?.exportedFunction(name);
				if (target && fn) return { fn, file: target };
			}
		}

		const assigned = file.functionsNamed(path)[0];
		if (assigned) return { fn: assigned, file };
		return null;
	}

	private objectMember(object: t.ObjectExpression, name: string): FunctionNode | null {
		const property = objectProperty(object, name);
		if (!property) return null;
		if (property.type === "ObjectMethod") return property;
		const value = unwrap(property.value);
		return isFunction(value) ? value : null;
	}

	/** `{ a() { this.b() }, b() {} }` のように、同じオブジェクトリテラルにあるメソッド。 */
	private siblingObjectMethod(file: FileModel, at: Node, name: string): FunctionNode | null {
		for (const ancestor of file.ancestorsOf(at)) {
			if (ancestor.type === "ObjectExpression") return this.objectMember(ancestor, name);
			if (ancestor.type === "ClassBody") return null;
		}
		return null;
	}

	private nearestFunction(
		file: FileModel,
		candidates: FunctionNode[],
		at: Node,
	): FunctionNode | null {
		if (candidates.length <= 1) return candidates[0] ?? null;
		let best: FunctionNode | null = null;
		let bestSize = Number.POSITIVE_INFINITY;
		for (const candidate of candidates) {
			const scope = file.enclosingFunction(candidate);
			if (scope === null) {
				if (best === null) best = candidate;
				continue;
			}
			if (!file.contains(scope, at)) continue;
			const size = (scope.end ?? 0) - (scope.start ?? 0);
			if (size < bestSize) {
				best = candidate;
				bestSize = size;
			}
		}
		return best ?? candidates[0] ?? null;
	}

	resolveClass(file: FileModel, callee: Node): { node: ClassNode; file: FileModel } | null {
		const path = pathOf(callee);
		if (path === null) return null;
		const local = file.classNamed(path);
		if (local) return { node: local, file };
		const binding = file.imports.get(path);
		if (binding) {
			const target = this.resolveModule(file, binding.source);
			const node = target?.exportedClass(binding.imported);
			if (target && node) return { node, file: target };
		}
		return null;
	}

	private findMethodDeep(
		file: FileModel,
		classNode: ClassNode,
		name: string,
		depth: number,
	): ResolvedFunction | null {
		const method = file.findMethod(classNode, name);
		if (method) return { fn: method, file };
		if (depth >= 3 || !classNode.superClass) return null;
		const parent = this.resolveClass(file, classNode.superClass);
		return parent ? this.findMethodDeep(parent.file, parent.node, name, depth + 1) : null;
	}

	// ---- 描画ループ ----

	/** その関数が、渡された先でその場で実行されるコールバック（forEachなど）や即時実行関数か。 */
	private isInlineSync(file: FileModel, fn: FunctionNode): boolean {
		if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
		const parent = file.parentOf(fn);
		if (!parent) return false;
		if (isCall(parent)) {
			if (unwrap(parent.callee) === fn) return true;
			if ((parent.arguments as Node[]).includes(fn)) {
				const name = methodCall(parent)?.name ?? lastSegment(calleePath(parent) ?? "");
				return !DEFERRED_CALLEES.has(name);
			}
			return false;
		}
		if (parent.type === "NewExpression") return (parent.arguments as Node[]).includes(fn);
		return false;
	}

	/** nodeを実行する関数。forEachのコールバックなどは外側の関数の一部として数える。 */
	executionOwner(file: FileModel, node: Node): FunctionNode | null {
		let fn = file.enclosingFunction(node);
		while (fn) {
			if (!this.isInlineSync(file, fn)) return fn;
			fn = file.enclosingFunction(fn);
		}
		return null;
	}

	/** rootの中で、nodeが条件分岐の内側にあるか。 */
	isConditional(file: FileModel, node: Node, root: Node): boolean {
		let child: Node = node;
		for (const ancestor of file.ancestorsOf(node)) {
			if (ancestor === root) return false;
			switch (ancestor.type) {
				case "IfStatement":
				case "ConditionalExpression":
					if (child !== ancestor.test) return true;
					break;
				case "LogicalExpression":
					if (child === ancestor.right) return true;
					break;
				case "SwitchCase":
				case "CatchClause":
					return true;
				default:
					break;
			}
			child = ancestor;
		}
		return false;
	}

	get loopRoots(): LoopRoot[] {
		return this.memo("loopRoots", () => {
			const roots: LoopRoot[] = [];
			for (const file of this.files) {
				for (const call of file.calls) {
					const kind = this.loopKindOf(call);
					if (kind === null) continue;
					const callback = (call.arguments as Node[])[0];
					const resolved = this.resolveFunction(file, callback);
					if (!resolved) continue;
					roots.push({ fn: resolved.fn, file: resolved.file, kind, site: call, siteFile: file });
				}
			}
			for (const { file, call } of this.r3f.frameCalls) {
				const resolved = this.resolveFunction(file, (call.arguments as Node[])[0]);
				if (!resolved) continue;
				roots.push({
					fn: resolved.fn,
					file: resolved.file,
					kind: "useFrame",
					site: call,
					siteFile: file,
				});
			}
			return roots;
		});
	}

	/** 呼び出しが描画ループを登録するものなら、その種類。 */
	loopKindOf(call: CallLike): LoopKind | null {
		const method = methodCall(call);
		if (method?.name === "setAnimationLoop") return "setAnimationLoop";
		const path = calleePath(call);
		if (path !== null && WINDOW_RAF.has(path)) return "raf";
		// session.requestAnimationFrame(...) はXRセッションのフレームループ
		if (method?.name === "requestAnimationFrame") return "xr-raf";
		return null;
	}

	private get reachMap(): Map<FunctionNode, Reach> {
		return this.memo("reach", () => {
			const callsByOwner = new Map<FunctionNode, Array<{ file: FileModel; call: CallLike }>>();
			for (const file of this.files) {
				for (const call of file.calls) {
					const owner = this.executionOwner(file, call);
					if (!owner) continue;
					let list = callsByOwner.get(owner);
					if (!list) {
						list = [];
						callsByOwner.set(owner, list);
					}
					list.push({ file, call });
				}
			}

			const reach = new Map<FunctionNode, Reach>();
			const queue: Array<{
				fn: FunctionNode;
				file: FileModel;
				unconditional: boolean;
				kind: LoopKind;
			}> = this.loopRoots.map((root) => ({
				fn: root.fn,
				file: root.file,
				unconditional: true,
				kind: root.kind,
			}));

			while (queue.length > 0) {
				const item = queue.shift();
				if (!item) break;
				const existing = reach.get(item.fn);
				if (existing) {
					const hadKind = existing.kinds.has(item.kind);
					const upgraded = !existing.unconditional && item.unconditional;
					if (hadKind && !upgraded) continue;
					existing.kinds.add(item.kind);
					if (upgraded) existing.unconditional = true;
				} else {
					reach.set(item.fn, {
						fn: item.fn,
						file: item.file,
						unconditional: item.unconditional,
						kinds: new Set([item.kind]),
					});
				}
				const state = reach.get(item.fn) as Reach;
				for (const { file, call } of callsByOwner.get(item.fn) ?? []) {
					const target = this.resolveCallTarget(file, call);
					if (!target || target.fn === item.fn) continue;
					queue.push({
						fn: target.fn,
						file: target.file,
						unconditional: state.unconditional && !this.isConditional(file, call, item.fn),
						kind: item.kind,
					});
				}
			}
			return reach;
		});
	}

	private resolveCallTarget(file: FileModel, call: CallLike): ResolvedFunction | null {
		const method = methodCall(call);
		if (method && (method.name === "call" || method.name === "apply")) {
			return this.resolveFunction(file, method.object);
		}
		return this.resolveFunction(file, call.callee);
	}

	reachOf(fn: FunctionNode): Reach | null {
		return this.reachMap.get(fn) ?? null;
	}

	/** nodeが描画ループから毎フレーム実行されるなら、その到達情報。 */
	loopContext(file: FileModel, node: Node): { reach: Reach; conditional: boolean } | null {
		const owner = this.executionOwner(file, node);
		if (!owner) return null;
		const reach = this.reachMap.get(owner);
		if (!reach) return null;
		return { reach, conditional: !reach.unconditional || this.isConditional(file, node, owner) };
	}

	/** その関数を根とするループから到達できる関数の集合（根を含む）。 */
	reachableFrom(root: ResolvedFunction): ResolvedFunction[] {
		const seen = new Map<FunctionNode, ResolvedFunction>([[root.fn, root]]);
		const queue: ResolvedFunction[] = [root];
		while (queue.length > 0) {
			const current = queue.shift();
			if (!current) break;
			for (const call of current.file.calls) {
				if (this.executionOwner(current.file, call) !== current.fn) continue;
				const target = this.resolveCallTarget(current.file, call);
				if (!target || seen.has(target.fn)) continue;
				seen.set(target.fn, target);
				queue.push(target);
			}
		}
		return [...seen.values()];
	}

	/** その関数の中（その場で実行されるコールバックを含む）にある `renderer.render(...)` や `composer.render()`。 */
	renderCallsIn(target: ResolvedFunction): CallLike[] {
		const out: CallLike[] = [];
		for (const call of target.file.methodCalls("render")) {
			if (this.executionOwner(target.file, call) !== target.fn) continue;
			const object = pathOf(methodCall(call)?.object);
			if (this.isRendererPath(object) || this.isComposerPath(object)) out.push(call);
		}
		return out;
	}

	/** XRセッション中かどうかを見て分岐しているコードか。 */
	mentionsPresenting(file: FileModel, node: Node): boolean {
		return /isPresenting|getSession\s*\(|\.session\b|sessionstart|sessionend/.test(
			file.textOf(node),
		);
	}

	/** オブジェクトリテラルから真偽値のプロパティを読む。書かれていなければ undefined。 */
	static readBoolean(object: t.ObjectExpression, name: string): boolean | null | undefined {
		const property = objectProperty(object, name);
		if (!property) return undefined;
		return booleanValue(objectPropertyValue(object, name));
	}
}
