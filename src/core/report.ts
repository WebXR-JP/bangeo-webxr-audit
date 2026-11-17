import type {
	AuditSummary,
	Category,
	CheckResult,
	CheckStatus,
	Finding,
	L10n,
	RuleMeta,
	Severity,
} from "./types.js";
import { SEVERITY_ORDER } from "./types.js";

export interface RuleOutcome {
	findings: Finding[];
	skipReason?: L10n;
}

export function toCheckResult(rule: RuleMeta, outcome: RuleOutcome): CheckResult {
	if (outcome.skipReason) {
		return { rule, status: "skipped", findings: [], skipReason: outcome.skipReason };
	}
	return { rule, status: statusOf(outcome.findings), findings: outcome.findings };
}

export function statusOf(findings: Finding[]): CheckStatus {
	let worst: Severity | null = null;
	for (const finding of findings) {
		if (worst === null || SEVERITY_ORDER[finding.severity] < SEVERITY_ORDER[worst]) {
			worst = finding.severity;
		}
	}
	return worst ?? "pass";
}

export function summarize(checks: CheckResult[]): AuditSummary {
	const summary: AuditSummary = {
		checks: checks.length,
		passed: 0,
		skipped: 0,
		errors: 0,
		warnings: 0,
		infos: 0,
		fixable: 0,
	};
	for (const check of checks) {
		if (check.status === "pass") summary.passed += 1;
		if (check.status === "skipped") summary.skipped += 1;
		for (const finding of check.findings) {
			if (finding.severity === "error") summary.errors += 1;
			else if (finding.severity === "warning") summary.warnings += 1;
			else summary.infos += 1;
			if (finding.fix) summary.fixable += 1;
		}
	}
	return summary;
}

export function allFindings(checks: CheckResult[]): Finding[] {
	return checks.flatMap((check) => check.findings);
}

/** カテゴリーごとの最も重い状態。チェックリストの見出し行に使う。 */
export function categoryStatus(checks: CheckResult[], category: Category): CheckStatus {
	const inCategory = checks.filter((check) => check.rule.category === category);
	const active = inCategory.filter((check) => check.status !== "skipped");
	if (active.length === 0) return "skipped";
	return statusOf(active.flatMap((check) => check.findings));
}

export type RuleSetting = "off" | Severity;

/** 設定で指定された重大度の上書きと無効化を反映する。 */
export function applyRuleSettings(
	checks: CheckResult[],
	settings: Record<string, RuleSetting> | undefined,
): CheckResult[] {
	if (!settings) return checks;
	const result: CheckResult[] = [];
	for (const check of checks) {
		const setting = settings[check.rule.id];
		if (setting === undefined) {
			result.push(check);
			continue;
		}
		if (setting === "off") continue;
		const findings = check.findings.map((finding) => ({ ...finding, severity: setting }));
		result.push({
			...check,
			rule: { ...check.rule, severity: setting },
			findings,
			status: check.status === "skipped" ? "skipped" : statusOf(findings),
		});
	}
	return result;
}
