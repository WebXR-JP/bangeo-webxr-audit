import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { extensionOf, SOURCE_EXTENSIONS } from "./parse.js";

const IGNORED_DIRECTORIES = new Set([
	"node_modules",
	"dist",
	"build",
	"out",
	"coverage",
	"vendor",
	"bower_components",
	"__tests__",
	"__mocks__",
]);
const ASSET_EXTENSIONS = new Set([".glb", ".gltf"]);
const IGNORED_FILES =
	/(\.min\.[cm]?js|\.d\.[cm]?ts|\.(test|spec|stories)\.[cm]?[jt]sx?|\.config\.[cm]?[jt]s)$/;
/** これより大きいソースはバンドル済みのライブラリとみなして読まない。 */
const MAX_SOURCE_BYTES = 600 * 1024;

export interface ScannedFile {
	/** 絶対パス */
	absolute: string;
	/** 検査ルートからの相対パス（区切りは `/`） */
	relative: string;
	size: number;
}

export interface ScanResult {
	root: string;
	sources: ScannedFile[];
	assets: ScannedFile[];
	/** 大きすぎて読み飛ばしたソース */
	skipped: ScannedFile[];
}

export interface ScanOptions {
	/** 相対パスに対する除外パターン（`*` と `**` が使える） */
	exclude?: string[];
}

/** `*`（1階層の任意の文字列）、`**`（階層をまたぐ）、`?`（1文字）を正規表現に直す。 */
export function globToRegExp(glob: string): RegExp {
	const text = glob.replace(/\\/g, "/");
	let pattern = "";
	for (let i = 0; i < text.length; i += 1) {
		const char = text[i] as string;
		if (char === "*" && text[i + 1] === "*") {
			i += 1;
			if (text[i + 1] === "/") {
				i += 1;
				pattern += "(?:.*/)?";
			} else {
				pattern += ".*";
			}
		} else if (char === "*") {
			pattern += "[^/]*";
		} else if (char === "?") {
			pattern += "[^/]";
		} else {
			pattern += /[.+^${}()|[\]\\]/.test(char) ? `\\${char}` : char;
		}
	}
	return new RegExp(`^(?:.*/)?${pattern}(?:/.*)?$`);
}

export async function scanProject(target: string, options: ScanOptions = {}): Promise<ScanResult> {
	const absoluteTarget = path.resolve(target);
	const info = await stat(absoluteTarget);
	const root = info.isDirectory() ? absoluteTarget : path.dirname(absoluteTarget);
	const result: ScanResult = { root, sources: [], assets: [], skipped: [] };
	const excludes = (options.exclude ?? []).map(globToRegExp);

	const visitFile = (absolute: string, size: number, explicit: boolean) => {
		const relative = path.relative(root, absolute).split(path.sep).join("/");
		if (!explicit && excludes.some((pattern) => pattern.test(relative))) return;
		const extension = extensionOf(relative);
		const file: ScannedFile = { absolute, relative, size };
		if (ASSET_EXTENSIONS.has(extension)) {
			result.assets.push(file);
			return;
		}
		if (!SOURCE_EXTENSIONS.has(extension)) return;
		if (!explicit && IGNORED_FILES.test(relative)) return;
		if (size > MAX_SOURCE_BYTES) {
			result.skipped.push(file);
			return;
		}
		result.sources.push(file);
	};

	if (!info.isDirectory()) {
		visitFile(absoluteTarget, info.size, true);
		return result;
	}

	const walk = async (directory: string): Promise<void> => {
		const entries = await readdir(directory, { withFileTypes: true });
		entries.sort((a, b) => a.name.localeCompare(b.name));
		for (const entry of entries) {
			const absolute = path.join(directory, entry.name);
			if (entry.isDirectory()) {
				if (entry.name.startsWith(".") || IGNORED_DIRECTORIES.has(entry.name)) continue;
				const relative = path.relative(root, absolute).split(path.sep).join("/");
				if (excludes.some((pattern) => pattern.test(relative))) continue;
				await walk(absolute);
			} else if (entry.isFile()) {
				const extension = extensionOf(entry.name);
				if (!SOURCE_EXTENSIONS.has(extension) && !ASSET_EXTENSIONS.has(extension)) continue;
				const fileInfo = await stat(absolute);
				visitFile(absolute, fileInfo.size, false);
			}
		}
	};
	await walk(root);
	return result;
}
