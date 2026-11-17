/**
 * 共通の型。ブラウザーでも読み込むので、ここにNode.js専用のimportを置かない。
 */

export type Lang = "ja" | "en";

/** 日本語と英語の対訳。レポート出力時にどちらかを選ぶ。 */
export interface L10n {
	ja: string;
	en: string;
}

export type Severity = "error" | "warning" | "info";

export type Category =
	| "session"
	| "compatibility"
	| "input"
	| "comfort"
	| "visibility"
	| "performance";

/**
 * 検査の層。
 * - source: ソースコードの静的検査（WebXR APIとThree.jsの使い方）
 * - assets: glTF/GLBアセットの検査
 * - scene: 実行中のThree.jsシーンの検査
 */
export type Layer = "source" | "assets" | "scene";

export interface SourceLocation {
	/** 検査ルートからの相対パス（区切りは `/`） */
	file: string;
	/** 1始まり */
	line: number;
	/** 1始まり */
	column: number;
	endLine: number;
	endColumn: number;
}

/** ファイル全体に対する文字オフセットで表した置換。 */
export interface TextEdit {
	file: string;
	start: number;
	end: number;
	text: string;
}

export interface Fix {
	description: L10n;
	edits: TextEdit[];
}

export interface RuleMeta {
	id: string;
	layer: Layer;
	category: Category;
	severity: Severity;
	/** チェックリストに出す短い名前 */
	title: L10n;
	/** 何を、なぜ検査するのか */
	description: L10n;
	/** 根拠にした資料のURL */
	references?: string[];
}

export type FindingData = Record<string, string | number | boolean | null>;

export interface Finding {
	ruleId: string;
	layer: Layer;
	category: Category;
	severity: Severity;
	message: L10n;
	/** 直し方 */
	hint?: L10n;
	location?: SourceLocation;
	/** シーン内のオブジェクトやアセットなど、ソース位置以外の対象 */
	target?: string;
	/** 計測値 */
	data?: FindingData;
	/** 機械的に安全に直せる場合だけ付く */
	fix?: Fix;
}

export type CheckStatus = "pass" | "info" | "warning" | "error" | "skipped";

export interface CheckResult {
	rule: RuleMeta;
	status: CheckStatus;
	findings: Finding[];
	/** status が skipped のときの理由 */
	skipReason?: L10n;
}

export interface AuditSummary {
	checks: number;
	passed: number;
	skipped: number;
	errors: number;
	warnings: number;
	infos: number;
	/** `--fix` で直せる指摘の数 */
	fixable: number;
}

export const CATEGORIES: readonly Category[] = [
	"session",
	"compatibility",
	"input",
	"comfort",
	"visibility",
	"performance",
];

export const CATEGORY_TITLES: Record<Category, L10n> = {
	session: { ja: "WebXRセッション処理", en: "WebXR session handling" },
	compatibility: { ja: "互換性", en: "Compatibility" },
	input: { ja: "操作性（コントローラー・ハンド入力）", en: "Input (controllers and hands)" },
	comfort: { ja: "快適性", en: "Comfort" },
	visibility: { ja: "視認性", en: "Visibility" },
	performance: { ja: "描画パフォーマンス", en: "Rendering performance" },
};

export const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
