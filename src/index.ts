/**
 * @bangeo/webxr-audit
 * Three.jsで作ったWebXRコンテンツを診断し、直せる問題を修正する。
 */

export { type AuditOptions, type AuditReport, auditProject, TOOL } from "./audit.js";
export { type AuditConfig, CONFIG_FILE, loadConfig } from "./config.js";
export {
	type BudgetOverrides,
	type Budgets,
	DEVICE_BUDGETS,
	type DeviceProfile,
	degToDmm,
	dmmToDeg,
	resolveBudgets,
} from "./core/budgets.js";
export { allFindings, type RuleSetting, summarize } from "./core/report.js";
export type {
	AuditSummary,
	Category,
	CheckResult,
	CheckStatus,
	Finding,
	Fix,
	L10n,
	Lang,
	Layer,
	RuleMeta,
	Severity,
	SourceLocation,
	TextEdit,
} from "./core/types.js";
export {
	FEATURE_GROUPS,
	FEATURES,
	type FeatureGroup,
	type FeatureInfo,
} from "./features/catalog.js";
export {
	detectFeatures,
	type FeatureEvidence,
	type FeatureState,
	type FeatureUsage,
} from "./features/detect.js";
export {
	type AppliedFix,
	applyEdits,
	applyFixes,
	type FixResult,
	fixSources,
	planFixes,
} from "./fix/apply.js";
export { formatHtml } from "./reporters/html.js";
export { formatJson, toJson } from "./reporters/json.js";
export { formatMarkdown } from "./reporters/markdown.js";
export { findPitfall, formatPitfall, formatPitfallGuide } from "./reporters/pitfalls.js";
export { formatText } from "./reporters/text.js";
export { auditSources } from "./source/audit.js";
export { pitfalls } from "./source/pitfalls/index.js";
export {
	definePitfall,
	type Pitfall,
	type PitfallContext,
	type PitfallDefinition,
	type PitfallExample,
	type PitfallReport,
	type PitfallUse,
} from "./source/pitfalls/pitfall.js";
export { sourceRules } from "./source/rules/index.js";
