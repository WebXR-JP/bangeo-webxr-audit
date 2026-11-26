import type { AuditReport } from "../audit.js";
import { pick } from "../core/i18n.js";
import { categoryStatus } from "../core/report.js";
import {
	CATEGORIES,
	CATEGORY_TITLES,
	type CheckStatus,
	EVIDENCE_LABELS,
	type Lang,
} from "../core/types.js";
import { FEATURE_BY_ID, featureCode } from "../features/catalog.js";
import { isInUse } from "../features/detect.js";

export interface TextOptions {
	lang: Lang;
	color: boolean;
	/** 合格・対象外のチェックも並べる */
	verbose: boolean;
}

const ICONS: Record<CheckStatus, string> = {
	pass: "✓",
	info: "i",
	warning: "⚠",
	error: "✕",
	skipped: "–",
};
const CODES: Record<CheckStatus, string> = {
	pass: "32",
	info: "36",
	warning: "33",
	error: "31",
	skipped: "90",
};

export const TEXT = {
	target: { ja: "対象", en: "Target" },
	sources: { ja: "ソース", en: "sources" },
	assets: { ja: "アセット", en: "assets" },
	fixable: { ja: "自動修正できます", en: "auto-fixable" },
	run: { ja: "実行", en: "Run" },
	features: { ja: "使っているXR機能", en: "XR features in use" },
	unrequested: { ja: "未要求", en: "not requested" },
	visual: {
		ja: "図解つきのレポート: bangeo webxr audit --report",
		en: "Illustrated report: bangeo webxr audit --report",
	},
	disclaimer: {
		ja: "この検査は実機での確認を置き換えるものではありません。見やすさ、快適さ、フレームレートは、ヘッドセットで確かめてください。",
		en: "This audit does not replace testing on a device. Verify legibility, comfort and frame rate in a headset.",
	},
	noIssues: { ja: "問題は見つかりませんでした。", en: "No issues found." },
} as const;

/** 「Three.js 0.182.0 · React Three Fiber 9.5.0 · @react-three/xr 6.6.29」のような構成の表示。 */
export function stackLabels(report: AuditReport): string[] {
	const labels: string[] = [];
	const { three } = report;
	if (!three.detected) return labels;
	// React Three Fiberだけを取り込むプロジェクトでは、three のバージョンが分からないことがある
	if (three.version !== null || !three.reactThreeFiber)
		labels.push(`Three.js ${three.version ?? "?"}`);
	if (three.reactThreeFiber) {
		labels.push(`React Three Fiber${three.fiberVersion ? ` ${three.fiberVersion}` : ""}`);
		if (three.reactXrVersion) labels.push(`@react-three/xr ${three.reactXrVersion}`);
	}
	return labels;
}

export function summaryLines(report: AuditReport, lang: Lang): string[] {
	const { errors, warnings, infos, fixable } = report.summary;
	const issues = errors + warnings;
	const lines: string[] = [];
	if (lang === "ja") {
		if (issues === 0) lines.push(TEXT.noIssues.ja + (infos > 0 ? `（補足 ${infos}件）` : ""));
		else
			lines.push(
				`問題 ${issues}件（エラー ${errors}件、警告 ${warnings}件）${infos > 0 ? `、補足 ${infos}件` : ""}`,
			);
		if (fixable > 0) lines.push(`自動修正できる可能性があるもの ${fixable}件`);
	} else {
		if (issues === 0)
			lines.push(TEXT.noIssues.en + (infos > 0 ? ` (${infos} note${infos === 1 ? "" : "s"})` : ""));
		else {
			lines.push(
				`${issues} issue${issues === 1 ? "" : "s"} found (${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"})${
					infos > 0 ? `, ${infos} note${infos === 1 ? "" : "s"}` : ""
				}`,
			);
		}
		if (fixable > 0) lines.push(`${fixable} potentially auto-fixable`);
	}
	return lines;
}

export function formatText(report: AuditReport, options: TextOptions): string {
	const { lang } = options;
	const paint = (code: string, text: string) =>
		options.color ? `\u001b[${code}m${text}\u001b[0m` : text;
	const bold = (text: string) => paint("1", text);
	const dim = (text: string) => paint("2", text);
	const icon = (status: CheckStatus) => paint(CODES[status], ICONS[status]);
	const out: string[] = [];

	out.push(`${bold(report.tool.name)} ${dim(report.tool.version)}`);
	const meta = [`${pick(TEXT.target, lang)}: ${report.target}`, ...stackLabels(report)];
	meta.push(`${pick(TEXT.sources, lang)} ${report.files.sources}`);
	if (report.files.assets > 0) meta.push(`${pick(TEXT.assets, lang)} ${report.files.assets}`);
	out.push(dim(meta.join(" · ")));
	out.push("");

	for (const category of CATEGORIES) {
		const checks = report.checks.filter((check) => check.rule.category === category);
		if (checks.length === 0) continue;
		const status = categoryStatus(checks, category);
		if (status === "skipped" && !options.verbose) continue;
		out.push(`${icon(status)} ${bold(pick(CATEGORY_TITLES[category], lang))}`);
		for (const check of checks) {
			const hasFindings = check.findings.length > 0;
			if (!hasFindings && !options.verbose) continue;
			const fixable = check.findings.some((finding) => finding.fix);
			const tag = fixable ? ` ${paint("36", `[${pick(TEXT.fixable, lang)}]`)}` : "";
			// はまりどころは、どこまで確かめた話かを添える
			const evidence = check.rule.pitfall
				? ` ${dim(`[${pick(EVIDENCE_LABELS[check.rule.pitfall.evidence.level], lang)}]`)}`
				: "";
			out.push(
				`  ${icon(check.status)} ${pick(check.rule.title, lang)} ${dim(check.rule.id)}${evidence}${tag}`,
			);
			if (check.status === "skipped" && check.skipReason) {
				out.push(`      ${dim(pick(check.skipReason, lang))}`);
			}
			for (const finding of check.findings) {
				const where = finding.location
					? `${finding.location.file}:${finding.location.line}:${finding.location.column}`
					: (finding.target ?? "");
				if (where) out.push(`      ${paint("4", where)}`);
				out.push(`      ${pick(finding.message, lang)}`);
				if (finding.hint) out.push(`      ${dim(`→ ${pick(finding.hint, lang)}`)}`);
			}
		}
	}
	if (report.checks.length > 0) out.push("");

	const inUse = report.features.filter(isInUse);
	if (inUse.length > 0) {
		const names = inUse.map((usage) => {
			const info = FEATURE_BY_ID.get(usage.id);
			const code = info ? featureCode(info, report.three.reactThreeFiber) : usage.id;
			return usage.state === "unrequested" ? `${code} (${pick(TEXT.unrequested, lang)})` : code;
		});
		out.push(`${pick(TEXT.features, lang)}: ${names.join(", ")}`);
		out.push(dim(pick(TEXT.visual, lang)));
		out.push("");
	}

	if (report.checks.length > 0) {
		for (const line of summaryLines(report, lang)) out.push(bold(line));
		if (report.summary.fixable > 0) {
			out.push("");
			out.push(`${pick(TEXT.run, lang)}: ${paint("36", "bangeo webxr audit --fix")}`);
		}
		out.push("");
	}

	for (const note of report.notes) out.push(`${paint("33", "!")} ${pick(note, lang)}`);
	if (report.three.detected) out.push(dim(pick(TEXT.disclaimer, lang)));
	return `${out.join("\n").trimEnd()}\n`;
}
