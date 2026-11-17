/**
 * しきい値の既定値。すべて設定ファイルで上書きできる。
 *
 * 数値の根拠（2026年11月17日確認）:
 * - 描画予算: Meta「テストとパフォーマンス分析」のドローコール/三角形の目安
 *   https://developers.meta.com/horizon/documentation/unity/unity-perf/
 *   Quest 2: ドローコール 80-200（重い処理）〜400-600（軽い処理）、三角形 750k〜1M
 *   Quest 3: ドローコール 200-300（重い処理）〜700-1000（軽い処理）、三角形 1.3M〜1.8M
 *   ネイティブアプリ向けの値なので、WebXRではこれより余裕を持たせる前提で使う。
 * - 表示距離: Meta「Display」の「快適な表示距離」
 *   https://developers.meta.com/horizon/design/display/
 *   長く見るオブジェクトは0.5m以上、メニューやGUIは1mが快適とされる。
 * - 文字サイズ: Google Daydreamのdmm（1dmm = 1m先の1mm）。本文は24dmmが推奨。
 *   https://www.ryanhinojosa.com/2018/01/08/device-independent/
 */

export type DeviceProfile = "quest2" | "quest3";

export interface Range {
	warn: number;
	error: number;
}

export interface Budgets {
	device: DeviceProfile;
	/** 1フレームのドローコール数（両眼ぶん） */
	drawCalls: Range;
	/** 1フレームの三角形数（両眼ぶん） */
	triangles: Range;
	/** 影を落とさないものも含む、環境光以外のライト数。これを超えると警告 */
	directLights: number;
	/** 影を落とすライト数。これを超えると警告 */
	shadowLights: number;
	/** シャドウマップの一辺。これ以上で警告 */
	shadowMapSize: number;
	/** テクスチャーの長辺（px） */
	textureSize: Range;
	/** 非圧縮テクスチャーの推定GPUメモリー合計（MB）。これを超えると警告 */
	textureMemoryMB: number;
	/** glTF/GLBのファイルサイズ（MB）。これを超えると警告 */
	assetFileSizeMB: number;
	/** UIや文字を置く最短距離（m）。これ未満で警告 */
	uiMinDistance: number;
	/** 文字の見かけの大きさ（度）。フォントサイズ（em）の視角で測る */
	textAngularSizeDeg: Range;
	/** 立った状態の目の高さ（m）。XRセッション外で視点を仮定するときに使う */
	eyeHeight: number;
	/** 同じジオメトリーとマテリアルの組がこの数以上あればインスタンス化を提案する */
	instancingCandidates: number;
}

/** 1dmmは1m先の1mm。視角に直すと atan(1/1000)。 */
export const DEG_PER_DMM = (Math.atan(1 / 1000) * 180) / Math.PI;

export function dmmToDeg(dmm: number): number {
	return (Math.atan(dmm / 1000) * 180) / Math.PI;
}

export function degToDmm(deg: number): number {
	return Math.tan((deg * Math.PI) / 180) * 1000;
}

const SHARED = {
	directLights: 2,
	shadowLights: 1,
	shadowMapSize: 4096,
	textureSize: { warn: 2048, error: 4096 },
	textureMemoryMB: 256,
	assetFileSizeMB: 25,
	uiMinDistance: 0.5,
	// 警告: 本文推奨の24dmm（約1.37°）未満。
	// エラー: 約20PPDの表示でemが16px前後を下回る大きさ（0.8°）未満。
	textAngularSizeDeg: { warn: dmmToDeg(24), error: 0.8 },
	eyeHeight: 1.6,
	instancingCandidates: 10,
} as const;

export const DEVICE_BUDGETS: Record<DeviceProfile, Budgets> = {
	quest2: {
		device: "quest2",
		drawCalls: { warn: 200, error: 600 },
		triangles: { warn: 750_000, error: 1_000_000 },
		...SHARED,
		textureSize: { ...SHARED.textureSize },
		textAngularSizeDeg: { ...SHARED.textAngularSizeDeg },
	},
	quest3: {
		device: "quest3",
		drawCalls: { warn: 300, error: 1000 },
		triangles: { warn: 1_300_000, error: 1_800_000 },
		...SHARED,
		textureSize: { ...SHARED.textureSize },
		textAngularSizeDeg: { ...SHARED.textAngularSizeDeg },
	},
};

export const DEFAULT_DEVICE: DeviceProfile = "quest2";

export type BudgetOverrides = {
	[K in keyof Budgets]?: Budgets[K] extends Range ? Partial<Range> : Budgets[K];
};

function isRange(value: unknown): value is Range {
	return typeof value === "object" && value !== null && "warn" in value && "error" in value;
}

export function resolveBudgets(overrides: BudgetOverrides = {}): Budgets {
	const device = overrides.device ?? DEFAULT_DEVICE;
	const base = DEVICE_BUDGETS[device] ?? DEVICE_BUDGETS[DEFAULT_DEVICE];
	const result = { ...base } as Record<string, unknown>;
	for (const [key, value] of Object.entries(overrides)) {
		if (value === undefined || value === null) continue;
		const current = result[key];
		if (isRange(current) && typeof value === "object") {
			result[key] = { ...current, ...(value as Partial<Range>) };
		} else {
			result[key] = value;
		}
	}
	return result as unknown as Budgets;
}

export const BUDGET_REFERENCES = {
	metaPerf: "https://developers.meta.com/horizon/documentation/unity/unity-perf/",
	metaWebxrPerf: "https://developers.meta.com/horizon/documentation/web/webxr-perf-bp/",
	metaDisplay: "https://developers.meta.com/horizon/design/display/",
	metaComfort: "https://developers.meta.com/horizon/design/comfort/",
	dmm: "https://www.ryanhinojosa.com/2018/01/08/device-independent/",
} as const;
