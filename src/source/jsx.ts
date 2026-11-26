/**
 * JSXを読むための道具。React Three Fiberのコンポーネントと属性を調べるのに使う。
 */
import type * as t from "@babel/types";
import { booleanValue, type Node, numberValue, stringValue, unwrap } from "./ast.js";

function nameOf(node: t.JSXIdentifier | t.JSXMemberExpression | t.JSXNamespacedName): string {
	if (node.type === "JSXIdentifier") return node.name;
	if (node.type === "JSXNamespacedName") return `${node.namespace.name}:${node.name.name}`;
	return `${nameOf(node.object)}.${node.property.name}`;
}

/** `<a.b.C>` は "a.b.C"、`<mesh>` は "mesh"。 */
export function jsxName(element: t.JSXElement): string {
	return nameOf(element.openingElement.name);
}

export interface JsxAttribute {
	name: string;
	node: t.JSXAttribute;
	/** 属性の値の式。`<a b>` のように値を省いた属性は null（true と同じ意味）。 */
	value: Node | null;
}

export function jsxAttributes(element: t.JSXElement): JsxAttribute[] {
	const out: JsxAttribute[] = [];
	for (const attribute of element.openingElement.attributes) {
		if (attribute.type !== "JSXAttribute") continue;
		const name =
			attribute.name.type === "JSXIdentifier"
				? attribute.name.name
				: `${attribute.name.namespace.name}:${attribute.name.name.name}`;
		const raw = attribute.value;
		let value: Node | null = null;
		if (raw) {
			if (raw.type === "JSXExpressionContainer") {
				// `a={}` は値のない属性として扱えないので読み飛ばす
				if (raw.expression.type === "JSXEmptyExpression") continue;
				value = unwrap(raw.expression);
			} else {
				value = raw;
			}
		}
		out.push({ name, node: attribute, value });
	}
	return out;
}

export function jsxAttribute(element: t.JSXElement, name: string): JsxAttribute | null {
	for (const attribute of jsxAttributes(element)) {
		if (attribute.name === name) return attribute;
	}
	return null;
}

/** `<a {...props}>` のように、属性を静的に読み切れない要素か。 */
export function jsxHasSpread(element: t.JSXElement): boolean {
	return element.openingElement.attributes.some(
		(attribute) => attribute.type === "JSXSpreadAttribute",
	);
}

/** 真偽値の属性。`<a b>` は true。属性がなければ undefined、静的に決まらなければ null。 */
export function jsxBoolean(element: t.JSXElement, name: string): boolean | null | undefined {
	const attribute = jsxAttribute(element, name);
	if (!attribute) return undefined;
	if (attribute.value === null) return true;
	return booleanValue(attribute.value);
}

/** 文字列の属性。属性がなければ undefined、静的に決まらなければ null。 */
export function jsxString(element: t.JSXElement, name: string): string | null | undefined {
	const attribute = jsxAttribute(element, name);
	if (!attribute) return undefined;
	return stringValue(attribute.value);
}

/** 数値の属性。属性がなければ undefined、静的に決まらなければ null。 */
export function jsxNumber(element: t.JSXElement, name: string): number | null | undefined {
	const attribute = jsxAttribute(element, name);
	if (!attribute) return undefined;
	return numberValue(attribute.value);
}

/**
 * `[x, y, z]` の形の値を数値の並びとして読む。配列でなければ null。
 * 静的に決まらない要素は null になる。
 */
export function numberTuple(node: Node | null | undefined): Array<number | null> | null {
	const current = unwrap(node);
	if (current?.type !== "ArrayExpression") return null;
	return current.elements.map((element) =>
		element && element.type !== "SpreadElement" ? numberValue(element) : null,
	);
}

/** JSX要素の子孫にあたるJSX要素（自分自身は含まない）。 */
export function jsxDescendants(element: t.JSXElement): t.JSXElement[] {
	const out: t.JSXElement[] = [];
	const visit = (node: t.JSXElement | t.JSXFragment) => {
		for (const child of node.children) {
			if (child.type === "JSXElement") {
				out.push(child);
				visit(child);
			} else if (child.type === "JSXFragment") {
				visit(child);
			}
		}
	};
	visit(element);
	return out;
}
