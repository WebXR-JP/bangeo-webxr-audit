import { createRequire } from "node:module";
import { type AuditConfig, loadConfig } from "./config.js";
import { type Budgets, type DeviceProfile, resolveBudgets } from "./core/budgets.js";
import { l } from "./core/i18n.js";
import { applyRuleSettings, summarize } from "./core/report.js";
import type { AuditSummary, Category, CheckResult, L10n } from "./core/types.js";
import { detectFeatures, type FeatureUsage } from "./features/detect.js";
import { auditSource, type ParseProblem } from "./source/audit.js";
import { scanProject } from "./source/scan.js";

const manifest = createRequire(import.meta.url)("../package.json") as {
	name: string;
	version: string;
};

export const TOOL = {
	name: "Bangeo WebXR Audit",
	package: manifest.name,
	version: manifest.version,
};

export interface AuditOptions {
	/** 検査するディレクトリーかファイル。既定はカレントディレクトリー。 */
	target?: string;
	/** 描画予算の基準にする端末 */
	device?: DeviceProfile;
	/** 検査するカテゴリー。指定がなければすべて。 */
	only?: Category[];
	/** 設定ファイルのパス */
	configPath?: string;
	/** 設定を直接渡す（設定ファイルより優先） */
	config?: AuditConfig;
}

export interface AuditReport {
	tool: typeof TOOL;
	target: string;
	/** 検査ルートの絶対パス */
	root: string;
	generatedAt: string;
	three: {
		detected: boolean;
		version: string | null;
		/** React Three Fiberを使っているか */
		reactThreeFiber: boolean;
		/** @react-three/fiber のバージョン */
		fiberVersion: string | null;
		/** @react-three/xr のバージョン */
		reactXrVersion: string | null;
	};
	webxr: { detected: boolean; modes: string[] };
	files: { sources: number; assets: number; skipped: string[] };
	budgets: Budgets;
	checks: CheckResult[];
	summary: AuditSummary;
	/** プロジェクトが使っているWebXR機能 */
	features: FeatureUsage[];
	notes: L10n[];
	parseProblems: ParseProblem[];
}

export async function auditProject(options: AuditOptions = {}): Promise<AuditReport> {
	const target = options.target ?? ".";
	const preliminary = await scanProject(target);
	const config = {
		...(await loadConfig(preliminary.root, options.configPath)),
		...(options.config ?? {}),
	};
	const scan = config.exclude?.length
		? await scanProject(target, { exclude: config.exclude })
		: preliminary;
	const budgets = resolveBudgets({
		...(config.budgets ?? {}),
		device: options.device ?? config.device ?? config.budgets?.device,
	});

	const source = await auditSource(scan, budgets);
	const project = source.project;

	let checks: CheckResult[] = applyRuleSettings(source.checks, config.rules);
	if (options.only && options.only.length > 0) {
		const wanted = new Set(options.only);
		checks = checks.filter((check) => wanted.has(check.rule.category));
	}

	const notes: L10n[] = [];
	if (!project.usesThree) {
		notes.push(
			l(
				"Three.jsを使うコードが見つかりませんでした。このツールはThree.jsで作られたWebXRコンテンツ専用です。",
				"No Three.js code was found. This tool only audits WebXR content built with Three.js.",
			),
		);
	} else if (!project.usesXr) {
		notes.push(
			l(
				"WebXRを使うコード（renderer.xr.enabled、VRButton、requestSession、@react-three/xr の <XR> など）が見つかりませんでした。WebXRに関する検査の多くは対象外になります。",
				"No WebXR usage was found (renderer.xr.enabled, VRButton, requestSession, <XR> from @react-three/xr and so on). Most WebXR checks do not apply.",
			),
		);
	}
	if (source.parseProblems.length > 0) {
		const files = [...new Set(source.parseProblems.map((problem) => problem.file))];
		notes.push(
			l(
				`${files.length}個のファイルに構文を解析できない箇所があり、その部分は検査していません（${files.slice(0, 3).join("、")}）。`,
				`${files.length} file(s) contain code that could not be parsed and was not checked (${files.slice(0, 3).join(", ")}).`,
			),
		);
	}
	if (scan.skipped.length > 0) {
		notes.push(
			l(
				`${scan.skipped.length}個の大きなファイルは、ビルド済みのライブラリとみなして読み飛ばしました。`,
				`${scan.skipped.length} large file(s) were skipped as prebuilt libraries.`,
			),
		);
	}

	return {
		tool: TOOL,
		target,
		root: scan.root,
		generatedAt: new Date().toISOString(),
		three: {
			detected: project.usesThree,
			version: project.environment.threeVersion ?? null,
			reactThreeFiber: project.usesR3F,
			fiberVersion: project.usesR3F ? (project.environment.fiberVersion ?? null) : null,
			reactXrVersion: project.r3f.usesReactXr ? (project.environment.reactXrVersion ?? null) : null,
		},
		webxr: {
			detected: project.usesXr,
			modes: [...project.modes].filter((mode) => mode !== "unknown"),
		},
		files: {
			sources: scan.sources.length,
			assets: scan.assets.length,
			skipped: scan.skipped.map((file) => file.relative),
		},
		budgets,
		checks,
		summary: summarize(checks),
		features: project.usesThree ? detectFeatures(project) : [],
		notes,
		parseProblems: source.parseProblems,
	};
}
