import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Finding, TextEdit } from "../core/types.js";

export interface AppliedFix {
	finding: Finding;
	applied: boolean;
	/** 適用しなかった理由 */
	reason?: "overlap";
}

export interface FixResult {
	fixes: AppliedFix[];
	/** 書き換えたファイル（検査ルートからの相対パス） */
	files: string[];
}

/** 置換を後ろから順に当てる。 */
export function applyEdits(text: string, edits: TextEdit[]): string {
	const ordered = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
	let result = text;
	for (const edit of ordered) {
		result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
	}
	return result;
}

function overlaps(a: TextEdit, b: TextEdit): boolean {
	if (a.file !== b.file) return false;
	// 同じ位置への挿入どうしも順序が決まらないので重なりとして扱う
	if (a.start === a.end && b.start === b.end) return a.start === b.start;
	return a.start < b.end && b.start < a.end;
}

/**
 * 指摘に付いた修正のうち、互いに重ならないものを選ぶ。
 * 重なった修正は見送る。再検査すれば次の実行で適用できる。
 */
export function planFixes(findings: Finding[]): {
	fixes: AppliedFix[];
	edits: Map<string, TextEdit[]>;
} {
	const accepted: TextEdit[] = [];
	const fixes: AppliedFix[] = [];
	const edits = new Map<string, TextEdit[]>();
	for (const finding of findings) {
		if (!finding.fix) continue;
		const conflict = finding.fix.edits.some((edit) =>
			accepted.some((other) => overlaps(edit, other)),
		);
		if (conflict) {
			fixes.push({ finding, applied: false, reason: "overlap" });
			continue;
		}
		for (const edit of finding.fix.edits) {
			accepted.push(edit);
			const list = edits.get(edit.file) ?? [];
			list.push(edit);
			edits.set(edit.file, list);
		}
		fixes.push({ finding, applied: true });
	}
	return { fixes, edits };
}

/** メモリー上のソースに修正を当てる。 */
export function fixSources(
	sources: Array<{ path: string; text: string }>,
	findings: Finding[],
): { sources: Array<{ path: string; text: string }>; fixes: AppliedFix[] } {
	const { fixes, edits } = planFixes(findings);
	return {
		fixes,
		sources: sources.map((source) => {
			const list = edits.get(source.path);
			return list ? { path: source.path, text: applyEdits(source.text, list) } : source;
		}),
	};
}

/** 検査ルート以下のファイルに修正を書き込む。 */
export async function applyFixes(root: string, findings: Finding[]): Promise<FixResult> {
	const { fixes, edits } = planFixes(findings);
	const files: string[] = [];
	for (const [relative, list] of edits) {
		const absolute = path.resolve(root, relative);
		// 検査ルートの外は書き換えない
		const inside = path.relative(path.resolve(root), absolute);
		if (inside.startsWith("..") || path.isAbsolute(inside)) continue;
		const text = await readFile(absolute, "utf8");
		await writeFile(absolute, applyEdits(text, list), "utf8");
		files.push(relative);
	}
	return { fixes, files };
}
