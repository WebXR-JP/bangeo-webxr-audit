/**
 * Babel ASTを読むための小さな道具。
 * 型情報は使わず、識別子名とメンバー参照の形だけで判断する。
 */
import type * as t from "@babel/types";

export type Node = t.Node;
export type CallLike = t.CallExpression | t.OptionalCallExpression;
export type MemberLike = t.MemberExpression | t.OptionalMemberExpression;
export type FunctionNode =
	| t.FunctionDeclaration
	| t.FunctionExpression
	| t.ArrowFunctionExpression
	| t.ObjectMethod
	| t.ClassMethod
	| t.ClassPrivateMethod;
export type ClassNode = t.ClassDeclaration | t.ClassExpression;

/** 走査しないキー。位置情報、コメント、型注釈は検査に使わない。 */
const SKIP_KEYS = new Set([
	"loc",
	"start",
	"end",
	"range",
	"extra",
	"leadingComments",
	"trailingComments",
	"innerComments",
	"errors",
	"comments",
	"tokens",
	"typeAnnotation",
	"typeParameters",
	"typeArguments",
	"returnType",
	"superTypeParameters",
	"superTypeArguments",
	"implements",
	"predicate",
]);

/** 実行時のコードを持たない宣言。中に入らない。 */
const TYPE_ONLY = new Set([
	"TSInterfaceDeclaration",
	"TSTypeAliasDeclaration",
	"TSDeclareFunction",
	"TSDeclareMethod",
	"TSEnumDeclaration",
	"TSImportEqualsDeclaration",
	"TSNamespaceExportDeclaration",
]);

export function isNode(value: unknown): value is Node {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { type?: unknown }).type === "string"
	);
}

export function childrenOf(node: Node): Node[] {
	const out: Node[] = [];
	const record = node as unknown as Record<string, unknown>;
	for (const key in record) {
		if (SKIP_KEYS.has(key)) continue;
		const value = record[key];
		if (Array.isArray(value)) {
			for (const item of value) {
				if (isNode(item) && !TYPE_ONLY.has(item.type)) out.push(item);
			}
		} else if (isNode(value) && !TYPE_ONLY.has(value.type)) {
			out.push(value);
		}
	}
	return out;
}

/** 行きがけ順の走査。visitが false を返すと、そのノードの子には入らない。 */
export function walk(
	root: Node,
	visit: (node: Node, parent: Node | null) => boolean | undefined,
): void {
	const stack: Array<[Node, Node | null]> = [[root, null]];
	while (stack.length > 0) {
		const [node, parent] = stack.pop() as [Node, Node | null];
		if (visit(node, parent) === false) continue;
		const children = childrenOf(node);
		for (let i = children.length - 1; i >= 0; i -= 1) {
			stack.push([children[i] as Node, node]);
		}
	}
}

/** `x as T`、`x!`、`(x)` などの包みを外す。 */
export function unwrap(node: Node | null | undefined): Node | null {
	let current: Node | null | undefined = node;
	while (current) {
		switch (current.type) {
			case "TSAsExpression":
			case "TSSatisfiesExpression":
			case "TSNonNullExpression":
			case "TSTypeAssertion":
			case "TSInstantiationExpression":
			case "ParenthesizedExpression":
			case "TypeCastExpression":
				current = (current as unknown as { expression: Node }).expression;
				continue;
			default:
				return current;
		}
	}
	return null;
}

/** `await x` も外す。「この変数に何が入るか」を見るときに使う。 */
export function unwrapAwait(node: Node | null | undefined): Node | null {
	let current = unwrap(node);
	while (current && current.type === "AwaitExpression") {
		current = unwrap(current.argument);
	}
	return current;
}

export function isCall(node: Node | null | undefined): node is CallLike {
	return !!node && (node.type === "CallExpression" || node.type === "OptionalCallExpression");
}

export function isMember(node: Node | null | undefined): node is MemberLike {
	return !!node && (node.type === "MemberExpression" || node.type === "OptionalMemberExpression");
}

export function isFunction(node: Node | null | undefined): node is FunctionNode {
	if (!node) return false;
	switch (node.type) {
		case "FunctionDeclaration":
		case "FunctionExpression":
		case "ArrowFunctionExpression":
		case "ObjectMethod":
		case "ClassMethod":
		case "ClassPrivateMethod":
			return true;
		default:
			return false;
	}
}

export function isClass(node: Node | null | undefined): node is ClassNode {
	return !!node && (node.type === "ClassDeclaration" || node.type === "ClassExpression");
}

/** メンバー参照のプロパティ名。動的な添字は null。 */
export function propertyName(member: MemberLike): string | null {
	const property = member.property;
	if (!member.computed) {
		if (property.type === "Identifier") return property.name;
		if (property.type === "PrivateName") return `#${property.id.name}`;
		return null;
	}
	if (property.type === "StringLiteral") return property.value;
	if (property.type === "NumericLiteral") return String(property.value);
	return null;
}

/**
 * `this.renderer.xr` のような参照を点区切りの文字列にする。
 * 呼び出しや動的な添字を含む式は null。
 */
export function pathOf(node: Node | null | undefined): string | null {
	const current = unwrap(node);
	if (!current) return null;
	switch (current.type) {
		case "Identifier":
			return current.name;
		case "ThisExpression":
			return "this";
		case "Super":
			return "super";
		case "MemberExpression":
		case "OptionalMemberExpression": {
			const object = pathOf(current.object);
			if (object === null) return null;
			const name = propertyName(current);
			if (name === null) return null;
			return `${object}.${name}`;
		}
		default:
			return null;
	}
}

/** pathOf と同じだが、動的な添字を `[]` として残す。名前で推測するときに使う。 */
export function loosePathOf(node: Node | null | undefined): string | null {
	const current = unwrap(node);
	if (!current) return null;
	switch (current.type) {
		case "Identifier":
			return current.name;
		case "ThisExpression":
			return "this";
		case "MemberExpression":
		case "OptionalMemberExpression": {
			const object = loosePathOf(current.object);
			if (object === null) return null;
			const name = propertyName(current);
			return name === null ? `${object}[]` : `${object}.${name}`;
		}
		default:
			return null;
	}
}

export function lastSegment(path: string): string {
	const index = path.lastIndexOf(".");
	return index === -1 ? path : path.slice(index + 1);
}

export function calleePath(call: CallLike | t.NewExpression): string | null {
	return pathOf(call.callee);
}

/** `a.b.method(...)` の `a.b` と `method`。メソッド呼び出しでなければ null。 */
export function methodCall(call: CallLike): { object: Node; name: string } | null {
	const callee = unwrap(call.callee);
	if (!isMember(callee)) return null;
	const name = propertyName(callee);
	if (name === null) return null;
	return { object: callee.object, name };
}

export function stringValue(node: Node | null | undefined): string | null {
	const current = unwrap(node);
	if (!current) return null;
	if (current.type === "StringLiteral") return current.value;
	if (current.type === "TemplateLiteral" && current.expressions.length === 0) {
		return current.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join("");
	}
	return null;
}

export function booleanValue(node: Node | null | undefined): boolean | null {
	const current = unwrap(node);
	if (!current) return null;
	if (current.type === "BooleanLiteral") return current.value;
	if (current.type === "UnaryExpression" && current.operator === "!") {
		const inner = unwrap(current.argument);
		if (inner?.type === "NumericLiteral") return inner.value === 0;
	}
	return null;
}

const MATH_CONSTANTS: Record<string, number> = {
	"Math.PI": Math.PI,
	"Math.E": Math.E,
	"Math.SQRT2": Math.SQRT2,
	"Math.SQRT1_2": Math.SQRT1_2,
};

export type ConstResolver = (identifier: t.Identifier) => Node | null;

/**
 * 定数として計算できる数式の値。`Math.PI / 6` や `degToRad(30)` を扱う。
 * 変数を含む場合は resolve で定数の初期値を引けるときだけ計算する。
 */
export function numberValue(
	node: Node | null | undefined,
	resolve?: ConstResolver,
	depth = 0,
): number | null {
	const current = unwrap(node);
	if (!current || depth > 8) return null;
	switch (current.type) {
		case "NumericLiteral":
			return current.value;
		case "UnaryExpression": {
			const value = numberValue(current.argument, resolve, depth + 1);
			if (value === null) return null;
			if (current.operator === "-") return -value;
			if (current.operator === "+") return value;
			return null;
		}
		case "BinaryExpression": {
			const left = numberValue(current.left, resolve, depth + 1);
			const right = numberValue(current.right, resolve, depth + 1);
			if (left === null || right === null) return null;
			switch (current.operator) {
				case "+":
					return left + right;
				case "-":
					return left - right;
				case "*":
					return left * right;
				case "/":
					return right === 0 ? null : left / right;
				case "%":
					return right === 0 ? null : left % right;
				case "**":
					return left ** right;
				default:
					return null;
			}
		}
		case "MemberExpression": {
			const path = pathOf(current);
			if (path !== null && path in MATH_CONSTANTS) return MATH_CONSTANTS[path] ?? null;
			return null;
		}
		case "CallExpression": {
			const path = calleePath(current);
			if (path === null) return null;
			const name = lastSegment(path);
			if (name !== "degToRad" && name !== "radToDeg") return null;
			const value = numberValue(current.arguments[0], resolve, depth + 1);
			if (value === null) return null;
			return name === "degToRad" ? (value * Math.PI) / 180 : (value * 180) / Math.PI;
		}
		case "Identifier": {
			if (!resolve) return null;
			const init = resolve(current);
			return init ? numberValue(init, resolve, depth + 1) : null;
		}
		default:
			return null;
	}
}

export function objectProperty(
	object: t.ObjectExpression,
	name: string,
): t.ObjectProperty | t.ObjectMethod | null {
	for (const property of object.properties) {
		if (property.type === "SpreadElement") continue;
		const key = property.key;
		if (property.computed) {
			if (key.type === "StringLiteral" && key.value === name) return property;
			continue;
		}
		if (key.type === "Identifier" && key.name === name) return property;
		if (key.type === "StringLiteral" && key.value === name) return property;
	}
	return null;
}

export function objectPropertyValue(object: t.ObjectExpression, name: string): Node | null {
	const property = objectProperty(object, name);
	if (property?.type !== "ObjectProperty") return null;
	return unwrap(property.value);
}

export function hasSpread(object: t.ObjectExpression): boolean {
	return object.properties.some((property) => property.type === "SpreadElement");
}

/** 文字列リテラルだけでできた配列の中身。それ以外が混じると null。 */
export function stringArray(node: Node | null | undefined): string[] | null {
	const current = unwrap(node);
	if (current?.type !== "ArrayExpression") return null;
	const values: string[] = [];
	for (const element of current.elements) {
		const value = stringValue(element);
		if (value === null) return null;
		values.push(value);
	}
	return values;
}

export function functionName(node: FunctionNode): string | null {
	if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression") {
		return node.id?.name ?? null;
	}
	if (node.type === "ClassMethod" || node.type === "ObjectMethod") {
		return node.key.type === "Identifier" ? node.key.name : null;
	}
	if (node.type === "ClassPrivateMethod") return `#${node.key.id.name}`;
	return null;
}

export function memberKeyName(
	node:
		| t.ClassMethod
		| t.ClassPrivateMethod
		| t.ClassProperty
		| t.ClassPrivateProperty
		| t.ClassAccessorProperty,
): string | null {
	const key = node.key;
	if (key.type === "PrivateName") return `#${key.id.name}`;
	if ("computed" in node && node.computed) return key.type === "StringLiteral" ? key.value : null;
	if (key.type === "Identifier") return key.name;
	if (key.type === "StringLiteral") return key.value;
	return null;
}
