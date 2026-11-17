import type { Budgets } from "../core/budgets.js";
import { toCheckResult } from "../core/report.js";
import type {
	CheckResult,
	Finding,
	FindingData,
	Fix,
	L10n,
	RuleMeta,
	Severity,
} from "../core/types.js";
import type { FileModel } from "./file-model.js";
import type { ProjectModel } from "./project-model.js";

export interface ReportInput {
	file: FileModel;
	node: { start?: number | null; end?: number | null };
	message: L10n;
	hint?: L10n;
	severity?: Severity;
	data?: FindingData;
	fix?: Fix | null;
}

export interface SourceRuleContext {
	project: ProjectModel;
	budgets: Budgets;
	report(input: ReportInput): void;
}

export interface SourceRule {
	meta: RuleMeta;
	/** 検査対象がなければ、その理由を返す（スキップ扱いになる）。 */
	run(context: SourceRuleContext): L10n | undefined;
}

export function defineRule(
	meta: Omit<RuleMeta, "layer">,
	run: (context: SourceRuleContext) => L10n | undefined,
): SourceRule {
	return { meta: { ...meta, layer: "source" }, run };
}

export function runSourceRules(
	project: ProjectModel,
	rules: SourceRule[],
	budgets: Budgets,
): CheckResult[] {
	const results: CheckResult[] = [];
	for (const rule of rules) {
		const findings: Finding[] = [];
		const context: SourceRuleContext = {
			project,
			budgets,
			report(input) {
				const location = input.file.location(input.node);
				if (input.file.isDisabled(rule.meta.id, location.line)) return;
				const finding: Finding = {
					ruleId: rule.meta.id,
					layer: "source",
					category: rule.meta.category,
					severity: input.severity ?? rule.meta.severity,
					message: input.message,
					location,
				};
				if (input.hint) finding.hint = input.hint;
				if (input.data) finding.data = input.data;
				if (input.fix) finding.fix = input.fix;
				findings.push(finding);
			},
		};
		const skipReason = rule.run(context);
		findings.sort((a, b) => {
			const fileOrder = (a.location?.file ?? "").localeCompare(b.location?.file ?? "");
			if (fileOrder !== 0) return fileOrder;
			return (
				(a.location?.line ?? 0) - (b.location?.line ?? 0) ||
				(a.location?.column ?? 0) - (b.location?.column ?? 0)
			);
		});
		results.push(
			toCheckResult(rule.meta, skipReason ? { findings: [], skipReason } : { findings }),
		);
	}
	return results;
}
