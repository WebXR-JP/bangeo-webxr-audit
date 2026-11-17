import type { AuditReport } from "../audit.js";
import { pick } from "../core/i18n.js";
import type { Lang } from "../core/types.js";
import { FEATURE_BY_ID } from "../features/catalog.js";

/**
 * エージェントやCIが読むためのJSON。文言は指定した言語の文字列にして返す。
 * 自動修正の置換内容は含めず、直せるかどうかだけを `fixable` で示す。
 */
export function toJson(report: AuditReport, lang: Lang): unknown {
	return {
		tool: report.tool,
		target: report.target,
		root: report.root,
		generatedAt: report.generatedAt,
		three: report.three,
		webxr: report.webxr,
		files: report.files,
		summary: report.summary,
		checks: report.checks.map((check) => ({
			id: check.rule.id,
			layer: check.rule.layer,
			category: check.rule.category,
			title: pick(check.rule.title, lang),
			description: pick(check.rule.description, lang),
			status: check.status,
			...(check.skipReason ? { skipReason: pick(check.skipReason, lang) } : {}),
			...(check.rule.references ? { references: check.rule.references } : {}),
			findings: check.findings.map((finding) => ({
				severity: finding.severity,
				message: pick(finding.message, lang),
				...(finding.hint ? { hint: pick(finding.hint, lang) } : {}),
				...(finding.location
					? {
							file: finding.location.file,
							line: finding.location.line,
							column: finding.location.column,
						}
					: {}),
				...(finding.target ? { target: finding.target } : {}),
				...(finding.data ? { data: finding.data } : {}),
				fixable: Boolean(finding.fix),
				...(finding.fix ? { fix: pick(finding.fix.description, lang) } : {}),
			})),
		})),
		features: report.features.map((usage) => {
			const info = FEATURE_BY_ID.get(usage.id);
			return {
				id: usage.id,
				group: info?.group,
				name: info ? pick(info.name, lang) : usage.id,
				summary: info ? pick(info.summary, lang) : "",
				state: usage.state,
				used: usage.used,
				evidence: usage.evidence,
			};
		}),
		notes: report.notes.map((note) => pick(note, lang)),
		parseProblems: report.parseProblems,
	};
}

export function formatJson(report: AuditReport, lang: Lang): string {
	return `${JSON.stringify(toJson(report, lang), null, 2)}\n`;
}
