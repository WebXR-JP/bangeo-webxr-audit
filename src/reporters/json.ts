import type { AuditReport } from "../audit.js";
import { pick } from "../core/i18n.js";
import { EVIDENCE_LABELS, type Lang, type PitfallInfo } from "../core/types.js";
import { FEATURE_BY_ID } from "../features/catalog.js";

/** はまりどころの説明。エージェントが、原因を確かめて直すために読む。 */
export function pitfallJson(info: PitfallInfo, lang: Lang): unknown {
	return {
		symptom: pick(info.symptom, lang),
		cause: pick(info.cause, lang),
		fix: pick(info.fix, lang),
		...(info.autofix ? { autofix: pick(info.autofix, lang) } : {}),
		...(info.recipe ? { recipe: info.recipe } : {}),
		evidence: {
			level: info.evidence.level,
			label: pick(EVIDENCE_LABELS[info.evidence.level], lang),
			date: info.evidence.date,
			where: pick(info.evidence.where, lang),
			...(info.evidence.reproduce ? { reproduce: pick(info.evidence.reproduce, lang) } : {}),
		},
	};
}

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
			...(check.rule.pitfall ? { pitfall: pitfallJson(check.rule.pitfall, lang) } : {}),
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
