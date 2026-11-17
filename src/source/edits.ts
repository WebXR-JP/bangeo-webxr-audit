/**
 * 自動修正のためのテキスト置換を組み立てる。
 * 既存コードの字下げと引用符に合わせ、置換は必要最小限の範囲にとどめる。
 */
import type * as t from "@babel/types";
import type { TextEdit } from "../core/types.js";
import { type CallLike, type Node, objectProperty, unwrap } from "./ast.js";
import type { FileModel } from "./file-model.js";

/** offsetがある行の先頭の字下げ。 */
export function lineIndent(file: FileModel, offset: number): string {
	let start = offset;
	while (start > 0 && file.text[start - 1] !== "\n" && file.text[start - 1] !== "\r") start -= 1;
	let end = start;
	while (end < file.text.length && (file.text[end] === " " || file.text[end] === "\t")) end += 1;
	return file.text.slice(start, end);
}

export function newlineOf(file: FileModel): string {
	return file.text.includes("\r\n") ? "\r\n" : "\n";
}

/** 近くの文字列リテラルから引用符を決める。 */
export function quoteNear(file: FileModel, ...nodes: Array<Node | null | undefined>): '"' | "'" {
	for (const node of nodes) {
		const inner = unwrap(node);
		if (inner?.type === "StringLiteral") {
			const first = file.text[inner.start ?? 0];
			if (first === "'" || first === '"') return first;
		}
	}
	const single = (file.text.match(/'/g) ?? []).length;
	const double = (file.text.match(/"/g) ?? []).length;
	return single > double ? "'" : '"';
}

/** 文がセミコロンで終わる書き方か。 */
export function endsWithSemicolon(file: FileModel, statement: Node): boolean {
	return file.text[(statement.end ?? 1) - 1] === ";";
}

/** 文を取り除く。その行に他に何もなければ行ごと消す。 */
export function removeStatement(file: FileModel, statement: Node): TextEdit {
	let start = statement.start ?? 0;
	let end = statement.end ?? start;
	let lineStart = start;
	while (lineStart > 0 && (file.text[lineStart - 1] === " " || file.text[lineStart - 1] === "\t"))
		lineStart -= 1;
	const startsLine =
		lineStart === 0 || file.text[lineStart - 1] === "\n" || file.text[lineStart - 1] === "\r";
	let lineEnd = end;
	while (lineEnd < file.text.length && (file.text[lineEnd] === " " || file.text[lineEnd] === "\t"))
		lineEnd += 1;
	const endsLine =
		lineEnd >= file.text.length || file.text[lineEnd] === "\n" || file.text[lineEnd] === "\r";
	if (startsLine && endsLine) {
		start = lineStart;
		end = lineEnd;
		if (file.text[end] === "\r") end += 1;
		if (file.text[end] === "\n") end += 1;
		// ブロックの先頭の文を消したとき、直後の空行が先頭に残らないようにする
		const before = file.text.slice(0, start).replace(/[ \t]+$/, "");
		if (/\{\r?\n$/.test(before)) {
			const blank = /^[ \t]*\r?\n/.exec(file.text.slice(end));
			if (blank) end += blank[0].length;
		}
	}
	return { file: file.path, start, end, text: "" };
}

/** 文の直後の行にコードを足す。 */
export function insertAfterStatement(file: FileModel, statement: Node, code: string): TextEdit {
	const end = statement.end ?? 0;
	const indent = lineIndent(file, statement.start ?? 0);
	return { file: file.path, start: end, end, text: `${newlineOf(file)}${indent}${code}` };
}

/**
 * セッション初期化オプションの optionalFeatures に機能を1つ足す。
 * 引数が省略されていれば新しく渡し、オブジェクトリテラルならそこへ追記する。
 * 変数など、書き換え先を特定できない場合は null。
 */
export function addOptionalFeature(
	file: FileModel,
	call: CallLike,
	argumentIndex: number,
	feature: string,
	object: t.ObjectExpression | null,
): TextEdit[] | null {
	const args = call.arguments as Node[];
	const quote = quoteNear(file, ...args);
	const literal = `${quote}${feature}${quote}`;
	const argument = args[argumentIndex];

	if (!argument) {
		// 直前の引数までしか書かれていない場合だけ、後ろに足せる
		if (args.length !== argumentIndex) return null;
		const previous = args[argumentIndex - 1];
		if (!previous) return null;
		const at = previous.end ?? 0;
		return [{ file: file.path, start: at, end: at, text: `, { optionalFeatures: [${literal}] }` }];
	}

	if (!object) return null;
	const property = objectProperty(object, "optionalFeatures");
	if (property) {
		if (property.type !== "ObjectProperty") return null;
		const value = unwrap(property.value);
		if (value?.type !== "ArrayExpression") return null;
		const last = value.elements[value.elements.length - 1];
		if (!last) {
			return [
				{ file: file.path, start: value.start ?? 0, end: value.end ?? 0, text: `[${literal}]` },
			];
		}
		const at = last.end ?? 0;
		return [{ file: file.path, start: at, end: at, text: `, ${literal}` }];
	}

	const first = object.properties[0];
	if (!first) {
		return [
			{
				file: file.path,
				start: object.start ?? 0,
				end: object.end ?? 0,
				text: `{ optionalFeatures: [${literal}] }`,
			},
		];
	}
	const at = first.start ?? 0;
	const multiline = file.lineOf(object.start ?? 0) !== file.lineOf(at);
	const separator = multiline ? `,${newlineOf(file)}${lineIndent(file, at)}` : ", ";
	return [
		{ file: file.path, start: at, end: at, text: `optionalFeatures: [${literal}]${separator}` },
	];
}
