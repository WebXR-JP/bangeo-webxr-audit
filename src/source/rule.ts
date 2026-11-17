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

/** 同じ検査を、別のフレームワークの言葉で見せるための名前と説明。 */
export interface RuleVariant {
	title?: L10n;
	description?: L10n;
}

export interface SourceRule {
	meta: RuleMeta;
	/** React Three Fiberのプロジェクトで見せる名前と説明。検査の内容は同じ。 */
	r3f?: RuleVariant;
	/** React Three Fiberのプロジェクトだけで行う検査か。それ以外では結果に含めない。 */
	r3fOnly?: boolean;
	/** 検査対象がなければ、その理由を返す（スキップ扱いになる）。 */
	run(context: SourceRuleContext): L10n | undefined;
}

export function defineRule(
	definition: Omit<RuleMeta, "layer"> & { r3f?: RuleVariant; r3fOnly?: boolean },
	run: (context: SourceRuleContext) => L10n | undefined,
): SourceRule {
	const { r3f, r3fOnly, ...meta } = definition;
	const rule: SourceRule = { meta: { ...meta, layer: "source" }, run };
	if (r3f) rule.r3f = r3f;
	if (r3fOnly) rule.r3fOnly = true;
	return rule;
}

/** プロジェクトのフレームワークに合わせた名前と説明にする。 */
export function metaFor(rule: SourceRule, project: ProjectModel): RuleMeta {
	return project.usesR3F && rule.r3f ? { ...rule.meta, ...rule.r3f } : rule.meta;
}

export function runSourceRules(
	project: ProjectModel,
	rules: SourceRule[],
	budgets: Budgets,
): CheckResult[] {
	const results: CheckResult[] = [];
	for (const rule of rules) {
		if (rule.r3fOnly && !project.usesR3F) continue;
		const meta = metaFor(rule, project);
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
		results.push(toCheckResult(meta, skipReason ? { findings: [], skipReason } : { findings }));
	}
	return results;
}
