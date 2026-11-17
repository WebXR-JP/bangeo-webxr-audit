import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BudgetOverrides, DeviceProfile } from "./core/budgets.js";
import type { RuleSetting } from "./core/report.js";
import type { Lang } from "./core/types.js";

export interface AuditConfig {
	lang?: Lang;
	/** 描画予算の基準にする端末 */
	device?: DeviceProfile;
	/** 検査から外すパス（`*` と `**` が使える） */
	exclude?: string[];
	/** ルールごとの無効化と重大度の上書き */
	rules?: Record<string, RuleSetting>;
	/** しきい値の上書き */
	budgets?: BudgetOverrides;
}

export const CONFIG_FILE = "webxr-audit.config.json";

async function readJson(file: string): Promise<unknown> {
	return JSON.parse(await readFile(file, "utf8"));
}

/**
 * 設定を読み込む。優先順は、明示されたファイル、`webxr-audit.config.json`、
 * `package.json` の `webxrAudit` フィールド。
 */
export async function loadConfig(root: string, explicit?: string): Promise<AuditConfig> {
	if (explicit) {
		return (await readJson(path.resolve(explicit))) as AuditConfig;
	}
	try {
		return (await readJson(path.join(root, CONFIG_FILE))) as AuditConfig;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	try {
		const manifest = (await readJson(path.join(root, "package.json"))) as {
			webxrAudit?: AuditConfig;
		};
		if (manifest.webxrAudit && typeof manifest.webxrAudit === "object") return manifest.webxrAudit;
	} catch {
		// package.json がなければ既定値で進める
	}
	return {};
}
