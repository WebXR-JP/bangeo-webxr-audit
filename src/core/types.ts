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
	| "pitfall"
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

/**
 * はまりどころを、どこまで確かめたか。
 * - device: 実機で起き、直したあとに直ったことまで実機で確かめた
 * - source: ブラウザーやライブラリのソースコードを読んで確かめた
 * - docs: 仕様や公式のドキュメントに書かれている
 */
export type EvidenceLevel = "device" | "source" | "docs";

export interface PitfallEvidence {
	level: EvidenceLevel;
	/** 確かめた日（YYYY-MM-DD） */
	date: string;
	/** どの端末・ブラウザーで起きたか。または、どの資料で確かめたか */
	where: L10n;
	/** ヘッドセットを使わずに再現する方法。分かっている場合だけ書く */
	reproduce?: L10n;
}

/**
 * はまりどころの説明。ふつうのページでは動くのに、XRセッションの中では止まる・表示されない書き方について、
 * どう見えるか、なぜ起きるか、どう直すかをまとめたもの。
 */
export interface PitfallInfo {
	/** ユーザーにはどう見えるか */
	symptom: L10n;
	/** なぜ起きるか */
	cause: L10n;
	/** 直し方 */
	fix: L10n;
	/** `--fix` が書き換える内容。自動修正がない項目には付かない */
	autofix?: L10n;
	/** 直す前と直した後のコード */
	recipe?: { before: string; after: string };
	evidence: PitfallEvidence;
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
	/** はまりどころの検査のときだけ付く説明 */
	pitfall?: PitfallInfo;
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
	"pitfall",
	"compatibility",
	"input",
	"comfort",
	"visibility",
	"performance",
];

export const CATEGORY_TITLES: Record<Category, L10n> = {
	session: { ja: "WebXRセッション処理", en: "WebXR session handling" },
	pitfall: { ja: "XRセッション中のはまりどころ", en: "Pitfalls inside an XR session" },
	compatibility: { ja: "互換性", en: "Compatibility" },
	input: { ja: "操作性（コントローラー・ハンド入力）", en: "Input (controllers and hands)" },
	comfort: { ja: "快適性", en: "Comfort" },
	visibility: { ja: "視認性", en: "Visibility" },
	performance: { ja: "描画パフォーマンス", en: "Rendering performance" },
};

export const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export const EVIDENCE_LABELS: Record<EvidenceLevel, L10n> = {
	device: { ja: "実機で確認", en: "confirmed on a device" },
	source: { ja: "ソースコードで確認", en: "confirmed in source code" },
	docs: { ja: "資料で確認", en: "documented" },
};
