import type { AuditReport } from "../audit.js";
import { pick } from "../core/i18n.js";
import { CATEGORIES, CATEGORY_TITLES, type CheckStatus, type Lang } from "../core/types.js";
import { FEATURE_BY_ID, featureCode } from "../features/catalog.js";
import { isInUse } from "../features/detect.js";
import { stackLabels, summaryLines, TEXT } from "./text.js";

const MARKS: Record<CheckStatus, string> = {
	pass: "✓",
	info: "i",
	warning: "⚠",
	error: "✕",
	skipped: "–",
};

const STATE_LABELS = {
	active: { ja: "使用中", en: "in use" },
	required: { ja: "必須として要求", en: "requested as required" },
	optional: { ja: "任意として要求", en: "requested as optional" },
	default: { ja: "ライブラリの既定で要求", en: "requested by library defaults" },
	unrequested: { ja: "使っているが未要求", en: "used but not requested" },
	caution: { ja: "XRでは避ける", en: "avoid in XR" },
	unused: { ja: "未使用", en: "not used" },
} as const;

export function stateLabel(state: keyof typeof STATE_LABELS, lang: Lang): string {
	return STATE_LABELS[state][lang];
}

/** プルリクエストやIssueに貼るためのMarkdown。 */
export function formatMarkdown(report: AuditReport, lang: Lang): string {
	const out: string[] = [];
	out.push(`# ${report.tool.name}`);
	out.push("");
	const meta = [`${pick(TEXT.target, lang)}: \`${report.target}\``, ...stackLabels(report)];
	meta.push(`${pick(TEXT.sources, lang)} ${report.files.sources}`);
	out.push(meta.join(" · "));
	out.push("");
	for (const line of summaryLines(report, lang)) out.push(`**${line}**`);
	out.push("");

	for (const category of CATEGORIES) {
		const checks = report.checks.filter((check) => check.rule.category === category);
		if (checks.length === 0) continue;
		out.push(`## ${pick(CATEGORY_TITLES[category], lang)}`);
		out.push("");
		for (const check of checks) {
			out.push(`- ${MARKS[check.status]} **${pick(check.rule.title, lang)}** \`${check.rule.id}\``);
			if (check.status === "skipped" && check.skipReason)
				out.push(`  - ${pick(check.skipReason, lang)}`);
			for (const finding of check.findings) {
				const where = finding.location
					? `\`${finding.location.file}:${finding.location.line}\` `
					: finding.target
						? `\`${finding.target}\` `
						: "";
				const fixable = finding.fix ? ` _(${pick(TEXT.fixable, lang)})_` : "";
				out.push(`  - ${where}${pick(finding.message, lang)}${fixable}`);
				if (finding.hint) out.push(`    - → ${pick(finding.hint, lang)}`);
			}
		}
		out.push("");
	}

	const inUse = report.features.filter(isInUse);
	if (inUse.length > 0) {
		out.push(`## ${pick(TEXT.features, lang)}`);
		out.push("");
		for (const usage of inUse) {
			const info = FEATURE_BY_ID.get(usage.id);
			if (!info) continue;
			const where = usage.evidence[0]
				? ` — \`${usage.evidence[0].file}:${usage.evidence[0].line}\``
				: "";
			out.push(
				`- **${pick(info.name, lang)}** \`${featureCode(info, report.three.reactThreeFiber)}\`（${stateLabel(usage.state, lang)}）${where}`,
			);
			out.push(`  - ${pick(info.summary, lang)}`);
		}
		out.push("");
	}

	for (const note of report.notes) out.push(`> ${pick(note, lang)}`);
	if (report.three.detected) {
		out.push("");
		out.push(`> ${pick(TEXT.disclaimer, lang)}`);
	}
	return `${out.join("\n").trimEnd()}\n`;
}
