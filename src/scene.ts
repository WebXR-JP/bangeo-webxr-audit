/**
 * @bangeo/webxr-audit/scene
 * 実行中のThree.jsシーンを検査する。ブラウザーでもNode.jsでも読み込める。
 *
 * @example
 * import { auditScene, formatSceneReport } from "@bangeo/webxr-audit/scene";
 * console.log(formatSceneReport(auditScene({ scene, camera, renderer }), "ja"));
 */
import { pick } from "./core/i18n.js";
import type { Lang } from "./core/types.js";
import type { SceneAuditResult } from "./scene/audit.js";

export { DEVICE_BUDGETS, degToDmm, dmmToDeg, resolveBudgets } from "./core/budgets.js";
export type { CheckResult, Finding, Lang, Severity } from "./core/types.js";
export {
	auditScene,
	type SceneAuditInput,
	type SceneAuditResult,
	type SceneStats,
} from "./scene/audit.js";

const MARKS = { pass: "✓", info: "i", warning: "⚠", error: "✕", skipped: "–" } as const;

/** コンソールに出すための、色なしのテキスト。 */
export function formatSceneReport(result: SceneAuditResult, lang: Lang = "en"): string {
	const out: string[] = ["Bangeo WebXR Audit — scene"];
	const { stats } = result;
	out.push(
		lang === "ja"
			? `1フレームの推定: ドローコール ${stats.frameDrawCalls} / 三角形 ${stats.frameTriangles.toLocaleString("en-US")} / ライト ${stats.directLights} / テクスチャー ${stats.textures}（約${stats.textureMemoryMB}MB）`
			: `Per frame (estimated): ${stats.frameDrawCalls} draw calls / ${stats.frameTriangles.toLocaleString("en-US")} triangles / ${stats.directLights} lights / ${stats.textures} textures (about ${stats.textureMemoryMB} MB)`,
	);
	if (result.viewer.assumed) {
		out.push(
			lang === "ja"
				? "視点は、原点に立ったときの目の高さを仮定しています。"
				: "The viewpoint is assumed: standing eye height at the origin.",
		);
	}
	out.push("");
	for (const check of result.checks) {
		out.push(`${MARKS[check.status]} ${pick(check.rule.title, lang)}`);
		for (const finding of check.findings) {
			out.push(`    ${finding.target ?? ""}: ${pick(finding.message, lang)}`);
			if (finding.hint) out.push(`    → ${pick(finding.hint, lang)}`);
		}
	}
	return `${out.join("\n")}\n`;
}
