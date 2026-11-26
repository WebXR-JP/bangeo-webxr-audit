/**
 * はまりどころを見つけるための道具。
 * 「その呼び出しの結果を、コードが待っているか」「待ち時間に上限があるか」を、コードの形から読み取る。
 */
import {
	calleePath,
	isCall,
	isFunction,
	isMember,
	lastSegment,
	methodCall,
	type Node,
	pathOf,
	propertyName,
} from "../ast.js";
import { type FileModel, isThreeSource } from "../file-model.js";
import { jsxName } from "../jsx.js";
import type { ProjectModel } from "../project-model.js";
import { OBJECT_ELEMENTS } from "../r3f.js";

/**
 * Promiseの使われ方。
 * - awaited: await している、または .then() / .finally() に続きを渡している
 * - returned: 呼び出し元に返している（Promise.all に並べた場合や、配列に集めた場合を含む）
 * - bounded: Promise.race やタイムアウトつきの関数に渡していて、待ち時間に上限がある
 * - dropped: 結果を待っていない
 */
export type PromiseUse = "awaited" | "returned" | "bounded" | "dropped";

/** 型の包みと括弧。値はそのまま外へ流れる。 */
const TRANSPARENT = new Set([
	"TSAsExpression",
	"TSSatisfiesExpression",
	"TSNonNullExpression",
	"TSTypeAssertion",
	"ParenthesizedExpression",
	"TypeCastExpression",
]);

/** 名前から、待ち時間に上限を付ける関数と分かるもの（withTimeout、raceWithDeadline など）。 */
const BOUNDING_NAME = /timeout|deadline|race|atmost|within|timebox/i;

/** 渡した関数の戻り値を使わない呼び出し先。ここに渡した関数がPromiseを返しても、誰も待たない。 */
const IGNORES_RESULT = new Set([
	"forEach",
	"addEventListener",
	"setTimeout",
	"setInterval",
	"requestAnimationFrame",
	"queueMicrotask",
	"on",
	"once",
	"addListener",
	"subscribe",
	"useEffect",
	"useLayoutEffect",
]);

/** その関数が、戻り値を使わない呼び出し先に渡されているか（`images.forEach((image) => image.decode())`）。 */
function resultIgnored(file: FileModel, fn: Node): boolean {
	const call = file.parentOf(fn);
	if (!isCall(call) || !(call.arguments as Node[]).includes(fn)) return false;
	return IGNORES_RESULT.has(methodCall(call)?.name ?? lastSegment(calleePath(call) ?? ""));
}

/** 文が、関数から抜けて終わるか（`return`、`throw`、またはそれで終わるブロック）。 */
function exits(statement: Node | null | undefined): boolean {
	if (!statement) return false;
	if (statement.type === "ReturnStatement" || statement.type === "ThrowStatement") return true;
	if (statement.type === "BlockStatement") return exits(statement.body[statement.body.length - 1]);
	return false;
}

/** そのコールバックが、同じ関数の中でタイマーにも渡されているか（どちらか早いほうで先へ進む書き方）。 */
function alsoOnTimer(file: FileModel, callback: Node | undefined, at: Node): boolean {
	const name = pathOf(callback);
	if (name === null) return false;
	const scope = file.enclosingFunction(at);
	for (const call of file.calls) {
		if (lastSegment(calleePath(call) ?? "") !== "setTimeout") continue;
		if (scope !== null && !file.contains(scope, call)) continue;
		if (pathOf((call.arguments as Node[])[0]) === name) return true;
	}
	return false;
}

/** その名前（変数や `this.ready` のような参照）を読んでいる場所。宣言と代入の左辺は除く。 */
function readsOf(file: FileModel, path: string, scope: Node | null): Node[] {
	const out: Node[] = [];
	const inScope = (node: Node) => scope === null || file.contains(scope, node);
	if (!path.includes(".")) {
		for (const node of file.nodes("Identifier")) {
			if (node.name !== path || !inScope(node)) continue;
			const parent = file.parentOf(node);
			if (!parent) continue;
			if (parent.type === "VariableDeclarator" && parent.id === node) continue;
			if (parent.type === "AssignmentExpression" && parent.left === node) continue;
			if (isMember(parent) && parent.property === node && !parent.computed) continue;
			if (parent.type === "ObjectProperty" && parent.key === node && !parent.computed) continue;
			out.push(node);
		}
		return out;
	}
	for (const type of ["MemberExpression", "OptionalMemberExpression"] as const) {
		for (const node of file.nodes(type)) {
			if (pathOf(node) !== path || !inScope(node)) continue;
			const parent = file.parentOf(node);
			if (parent?.type === "AssignmentExpression" && parent.left === node) continue;
			out.push(node);
		}
	}
	return out;
}

function strongest(uses: PromiseUse[]): PromiseUse {
	for (const use of ["bounded", "awaited", "returned"] as const) {
		if (uses.includes(use)) return use;
	}
	return "dropped";
}

/**
 * その式が返すPromiseを、コードがどう扱っているか。
 * 変数に入れてから使う書き方は、同じ関数の中での使われ方まで追う。
 */
export function promiseUse(file: FileModel, expression: Node, depth = 0): PromiseUse {
	let node: Node = expression;
	for (;;) {
		const parent = file.parentOf(node);
		if (!parent) return "dropped";
		if (TRANSPARENT.has(parent.type)) {
			node = parent;
			continue;
		}
		switch (parent.type) {
			case "AwaitExpression":
				return "awaited";
			case "ReturnStatement":
			case "YieldExpression":
				return "returned";
			case "ArrowFunctionExpression":
				return parent.body === node && !resultIgnored(file, parent) ? "returned" : "dropped";
			case "LogicalExpression":
				node = parent;
				continue;
			case "ConditionalExpression":
				if (parent.test === node) return "dropped";
				node = parent;
				continue;
			case "SequenceExpression":
				if (parent.expressions[parent.expressions.length - 1] !== node) return "dropped";
				node = parent;
				continue;
			case "MemberExpression":
			case "OptionalMemberExpression": {
				if (parent.object !== node) return "dropped";
				const call = file.parentOf(parent);
				if (!isCall(call) || call.callee !== parent) return "dropped";
				const name = propertyName(parent);
				const args = call.arguments as Node[];
				if ((name === "then" || name === "finally") && args.length > 0) {
					return alsoOnTimer(file, args[0], call) ? "bounded" : "awaited";
				}
				// .catch() は失敗したときの続きだけ。待っているかどうかは、その先の鎖で決まる
				if (name === "then" || name === "finally" || name === "catch") {
					node = call;
					continue;
				}
				return "dropped";
			}
			case "ArrayExpression": {
				const call = file.parentOf(parent);
				if (!isCall(call) || (call.arguments as Node[])[0] !== parent) return "dropped";
				const callee = calleePath(call);
				if (callee === "Promise.race" || callee === "Promise.any") return "bounded";
				if (callee === "Promise.all" || callee === "Promise.allSettled") {
					node = call;
					continue;
				}
				return "dropped";
			}
			case "CallExpression":
			case "OptionalCallExpression": {
				if (!(parent.arguments as Node[]).includes(node)) return "dropped";
				const name = methodCall(parent)?.name ?? lastSegment(calleePath(parent) ?? "");
				if (BOUNDING_NAME.test(name)) return "bounded";
				if (calleePath(parent) === "Promise.resolve") {
					node = parent;
					continue;
				}
				// promises.push(image.decode()) のように集めたものは、あとでまとめて待つ
				return name === "push" ? "returned" : "dropped";
			}
			case "VariableDeclarator": {
				if (parent.init !== node || parent.id.type !== "Identifier" || depth >= 3) return "dropped";
				const reads = readsOf(file, parent.id.name, file.enclosingFunction(parent));
				return strongest(reads.map((read) => promiseUse(file, read, depth + 1)));
			}
			case "AssignmentExpression": {
				if (parent.right !== node || parent.operator !== "=" || depth >= 3) return "dropped";
				const target = pathOf(parent.left);
				if (target === null) return "dropped";
				const scope = target.includes(".") ? null : file.enclosingFunction(parent);
				return strongest(
					readsOf(file, target, scope).map((read) => promiseUse(file, read, depth + 1)),
				);
			}
			default:
				return "dropped";
		}
	}
}

/**
 * XRセッション中かどうかを見て分岐しているコードの内側か。
 * `if (!renderer.xr.isPresenting) { ... }` のように、作者がセッション中の動きを分けているとみなす。
 */
export function insideSessionCheck(project: ProjectModel, file: FileModel, node: Node): boolean {
	const mentions = (test: Node) => project.r3f.testsSession(file, test);
	let child: Node = node;
	for (const ancestor of file.ancestorsOf(node)) {
		if (ancestor.type === "IfStatement" || ancestor.type === "ConditionalExpression") {
			if (child !== ancestor.test && mentions(ancestor.test)) return true;
		} else if (ancestor.type === "LogicalExpression") {
			if (child === ancestor.right && mentions(ancestor.left)) return true;
		} else if (isFunction(ancestor) && ancestor.body.type === "BlockStatement") {
			// 関数の先頭で `if (gl.xr.isPresenting) return;` と抜けている書き方
			for (const statement of ancestor.body.body) {
				if ((statement.start ?? 0) >= (node.start ?? 0)) break;
				if (
					statement.type === "IfStatement" &&
					exits(statement.consequent) &&
					mentions(statement.test)
				) {
					return true;
				}
			}
		}
		child = ancestor;
	}
	return false;
}

/**
 * React Three Fiberで書かれたファイルか。
 * `@react-three/` のパッケージを取り込んでいるか、`<mesh>` のようなR3Fの要素を書いている
 * （R3Fの要素は取り込みなしで書けるので、取り込みだけでは見分けられない）。
 */
export function isR3fFile(file: FileModel): boolean {
	if (file.usesModule((source) => /^@react-three\//.test(source))) return true;
	return file.nodes("JSXElement").some((element) => OBJECT_ELEMENTS.has(jsxName(element)));
}

/** 3Dの描画に関わるファイルか（Three.jsを使っているか、React Three Fiberで書かれている）。 */
export function is3dFile(file: FileModel): boolean {
	return file.usesThree() || file.usesModule(isThreeSource) || isR3fFile(file);
}
