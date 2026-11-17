import { type ParserOptions, parse } from "@babel/parser";
import type * as t from "@babel/types";

type Plugin = NonNullable<ParserOptions["plugins"]>[number];

export interface ParseIssue {
	message: string;
	offset: number;
}

export interface SourceComment {
	value: string;
	start: number;
	end: number;
}

export interface MarkupInfo {
	/** `<script type="importmap">` の imports */
	importMap: Record<string, string> | null;
	/** `<script src="...">` の値 */
	scriptSources: string[];
}

export interface ParsedFile {
	/** 検査ルートからの相対パス（区切りは `/`） */
	path: string;
	text: string;
	/** JS/TSファイルは1つ、HTMLなどは `<script>` ごとに1つ */
	roots: t.File[];
	comments: SourceComment[];
	lineStarts: number[];
	issues: ParseIssue[];
	markup: MarkupInfo | null;
}

const MARKUP_EXTENSIONS = new Set([".html", ".htm", ".vue", ".svelte", ".astro"]);
const TS_EXTENSIONS = new Set([".ts", ".mts", ".cts"]);

export const SOURCE_EXTENSIONS = new Set([
	".js",
	".mjs",
	".cjs",
	".jsx",
	".ts",
	".mts",
	".cts",
	".tsx",
	...MARKUP_EXTENSIONS,
]);

export function extensionOf(path: string): string {
	const base = path.slice(path.lastIndexOf("/") + 1);
	const dot = base.lastIndexOf(".");
	return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

export function computeLineStarts(text: string): number[] {
	const starts = [0];
	for (let i = 0; i < text.length; i += 1) {
		const code = text.charCodeAt(i);
		if (code === 10) starts.push(i + 1);
		else if (code === 13 && text.charCodeAt(i + 1) !== 10) starts.push(i + 1);
	}
	return starts;
}

/** オフセットから行と列（どちらも1始まり）を求める。 */
export function positionAt(lineStarts: number[], offset: number): { line: number; column: number } {
	let low = 0;
	let high = lineStarts.length - 1;
	while (low < high) {
		const mid = (low + high + 1) >> 1;
		if ((lineStarts[mid] as number) <= offset) low = mid;
		else high = mid - 1;
	}
	return { line: low + 1, column: offset - (lineStarts[low] as number) + 1 };
}

function pluginsFor(language: "js" | "ts" | "tsx"): Plugin[] {
	if (language === "ts") return ["typescript", "decorators-legacy"];
	if (language === "tsx") return ["typescript", "jsx", "decorators-legacy"];
	return ["jsx", "decorators"];
}

interface Segment {
	code: string;
	offset: number;
	language: "js" | "ts" | "tsx";
	sourceType: "module" | "unambiguous";
}

function parseSegment(segment: Segment, lineStarts: number[], issues: ParseIssue[]): t.File | null {
	const position = positionAt(lineStarts, segment.offset);
	const options: ParserOptions = {
		sourceType: segment.sourceType,
		errorRecovery: true,
		allowReturnOutsideFunction: true,
		allowAwaitOutsideFunction: true,
		allowImportExportEverywhere: true,
		allowUndeclaredExports: true,
		attachComment: false,
		startIndex: segment.offset,
		startLine: position.line,
		startColumn: position.column - 1,
		plugins: pluginsFor(segment.language),
	};
	try {
		return parse(segment.code, options) as unknown as t.File;
	} catch (error) {
		const pos = (error as { pos?: unknown }).pos;
		issues.push({
			message: error instanceof Error ? error.message : String(error),
			offset: typeof pos === "number" ? pos : segment.offset,
		});
		return null;
	}
}

const SCRIPT_TAG = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const JS_SCRIPT_TYPES = new Set([
	"",
	"module",
	"text/javascript",
	"application/javascript",
	"text/ecmascript",
	"application/ecmascript",
	"text/babel",
]);

function attribute(attributes: string, name: string): string | null {
	const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
	const match = pattern.exec(attributes);
	if (!match) return null;
	return match[1] ?? match[2] ?? match[3] ?? "";
}

function extractSegments(
	text: string,
	extension: string,
): { segments: Segment[]; markup: MarkupInfo } {
	const commentRanges: Array<[number, number]> = [];
	for (const match of text.matchAll(HTML_COMMENT)) {
		commentRanges.push([match.index, match.index + match[0].length]);
	}
	const inComment = (offset: number) =>
		commentRanges.some(([start, end]) => offset >= start && offset < end);

	const segments: Segment[] = [];
	const markup: MarkupInfo = { importMap: null, scriptSources: [] };

	for (const match of text.matchAll(SCRIPT_TAG)) {
		if (inComment(match.index)) continue;
		const attributes = match[1] ?? "";
		const code = match[2] ?? "";
		const type = (attribute(attributes, "type") ?? "").trim().toLowerCase();
		const src = attribute(attributes, "src");
		if (src !== null) {
			markup.scriptSources.push(src);
			continue;
		}
		if (type === "importmap") {
			try {
				const parsed = JSON.parse(code) as { imports?: Record<string, string> };
				if (parsed.imports && typeof parsed.imports === "object") {
					markup.importMap = { ...(markup.importMap ?? {}), ...parsed.imports };
				}
			} catch {
				// 壊れたimportmapは読み飛ばす
			}
			continue;
		}
		if (!JS_SCRIPT_TYPES.has(type)) continue;
		if (code.trim() === "") continue;
		const lang = (attribute(attributes, "lang") ?? "").toLowerCase();
		const language = lang === "ts" || lang === "typescript" ? "ts" : lang === "tsx" ? "tsx" : "js";
		// `<script ...>` の直後がコードの先頭
		const offset = match.index + match[0].indexOf(">") + 1;
		const isModule = type === "module" || extension === ".vue" || extension === ".svelte";
		segments.push({ code, offset, language, sourceType: isModule ? "module" : "unambiguous" });
	}
	return { segments, markup };
}

export function parseSourceFile(path: string, text: string): ParsedFile {
	const extension = extensionOf(path);
	const lineStarts = computeLineStarts(text);
	const issues: ParseIssue[] = [];
	const roots: t.File[] = [];
	let markup: MarkupInfo | null = null;

	if (MARKUP_EXTENSIONS.has(extension)) {
		const extracted = extractSegments(text, extension);
		markup = extracted.markup;
		for (const segment of extracted.segments) {
			const root = parseSegment(segment, lineStarts, issues);
			if (root) roots.push(root);
		}
	} else {
		const language = extension === ".tsx" ? "tsx" : TS_EXTENSIONS.has(extension) ? "ts" : "js";
		const root = parseSegment(
			{ code: text, offset: 0, language, sourceType: "unambiguous" },
			lineStarts,
			issues,
		);
		if (root) roots.push(root);
	}

	const comments: SourceComment[] = [];
	for (const root of roots) {
		for (const comment of root.comments ?? []) {
			if (typeof comment.start === "number" && typeof comment.end === "number") {
				comments.push({ value: comment.value, start: comment.start, end: comment.end });
			}
		}
	}

	return { path, text, roots, comments, lineStarts, issues, markup };
}
