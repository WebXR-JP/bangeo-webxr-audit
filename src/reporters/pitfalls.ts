/**
 * はまりどころの説明書き（Markdown）。
 * スキルに入れる skills/bangeo-webxr-audit/pitfalls.md は、ここから作る（`pnpm run docs`）。
 */
import { pick } from "../core/i18n.js";
import { EVIDENCE_LABELS, type Lang, type Severity } from "../core/types.js";
import { pitfalls as ALL_PITFALLS } from "../source/pitfalls/index.js";
import { PITFALL_PREFIX, type Pitfall, type PitfallExample } from "../source/pitfalls/pitfall.js";

const UI = {
	title: { ja: "XRセッション中のはまりどころ", en: "Pitfalls inside an XR session" },
	generated: {
		ja: "自動生成したファイルです。直接は編集しません。内容は src/source/pitfalls/ の各ファイルにあり、`pnpm run docs` で作り直します。",
		en: "Generated file. Do not edit it by hand. The content lives in the files under src/source/pitfalls/ and is rebuilt with `pnpm run docs`.",
	},
	lead: {
		ja: "ふつうのページでは動くのに、XRセッションに入ると止まる、または表示されない書き方の一覧です。`bangeo webxr audit` がソースコードから見つけます。検査の名前は `pitfall/` で始まります。XRセッションを開始するコードがプロジェクトの中になくても検査します（セッションの開始をプラットフォームが受け持つワールドなど）。",
		en: "Code that works on a normal page but stops, or shows nothing, once an XR session starts. `bangeo webxr audit` finds these in source code; the check names start with `pitfall/`. They are checked even when the project contains no code that starts a session, as in worlds for platforms that start the session themselves.",
	},
	why: {
		ja: "多くは同じ原因で起きます。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれません。そのため、ページ本体の描画に合わせて進む処理は、セッションに入ると止まります。PCで開いたふつうのページでは、ページ本体が描かれ続けるので、同じコードが問題なく動きます。実機でXRセッションに入るまで気づけないのは、このためです。",
		en: "Most of them share one cause. On a standalone headset, the page itself is not drawn during an XR session, so anything that advances with the page's own frames stops when the session starts. On a normal page opened on a PC the page keeps being drawn and the same code works, which is why these go unnoticed until someone enters a session on a device.",
	},
	check: { ja: "検査", en: "Check" },
	severity: { ja: "重大度", en: "Severity" },
	symptom: { ja: "症状", en: "Symptom" },
	cause: { ja: "原因", en: "Cause" },
	fix: { ja: "直し方", en: "Fix" },
	autofix: {
		ja: "自動修正（`bangeo webxr audit --fix`）",
		en: "Automatic fix (`bangeo webxr audit --fix`)",
	},
	noAutofix: {
		ja: "ありません。下の「直した後」に合わせて書き直します。",
		en: "None. Rewrite the code along the lines of “After” below.",
	},
	evidence: { ja: "確かめ方", en: "Evidence" },
	confirmed: { ja: "確かめた内容", en: "What was confirmed" },
	reproduce: { ja: "ヘッドセットなしで再現する", en: "Reproducing without a headset" },
	references: { ja: "資料", en: "References" },
	before: { ja: "直す前", en: "Before" },
	after: { ja: "直した後", en: "After" },
	otherBad: { ja: "ほかに指摘される書き方", en: "Other code that is reported" },
	otherGood: { ja: "指摘されない書き方", en: "Code that is not reported" },
} as const;

const SEVERITY_LABELS: Record<Severity, { ja: string; en: string }> = {
	error: { ja: "エラー", en: "Error" },
	warning: { ja: "警告", en: "Warning" },
	info: { ja: "補足", en: "Note" },
};

/**
 * 文章をMarkdownに載せる。`<XR>` のような書き方がHTMLのタグとして消えないよう、`<` を置き換える
 * （バッククォートで囲んだ部分は、そのまま表示されるので触らない）。
 */
function prose(text: string): string {
	return text
		.split(/(`[^`]*`)/)
		.map((part, index) => (index % 2 === 1 ? part : part.replace(/</g, "&lt;")))
		.join("");
}

function firstSentence(text: string, lang: Lang): string {
	if (lang === "ja") {
		const end = text.indexOf("。");
		return end === -1 ? text : text.slice(0, end + 1);
	}
	const end = text.search(/\.(\s|$)/);
	return end === -1 ? text : text.slice(0, end + 1);
}

function evidenceLabel(pitfall: Pitfall, lang: Lang): string {
	const label = pick(EVIDENCE_LABELS[pitfall.evidence.level], lang);
	return lang === "ja"
		? `${label}（${pitfall.evidence.date}）`
		: `${label} (${pitfall.evidence.date})`;
}

function fence(example: PitfallExample): string {
	const extension = (example.path ?? "example.jsx").split(".").pop() ?? "js";
	return `\`\`\`${extension}\n${example.code.trim()}\n\`\`\``;
}

function exampleBlock(example: PitfallExample, lang: Lang): string[] {
	return [prose(pick(example.label, lang)), "", fence(example), ""];
}

/** GitHubが見出しに付けるアンカー。`pitfall/image-decode-wait` は `pitfallimage-decode-wait` になる。 */
function anchor(id: string): string {
	return id.replace(/[^a-z0-9-]/g, "");
}

/** はまりどころ1件の説明。 */
export function formatPitfall(pitfall: Pitfall, lang: Lang): string {
	const out: string[] = [];
	out.push(`## ${pitfall.id}`);
	out.push("");
	const text = (value: { ja: string; en: string }) => prose(pick(value, lang));
	out.push(`**${text(pitfall.title)}**`);
	out.push("");
	out.push(`- **${pick(UI.severity, lang)}**: ${pick(SEVERITY_LABELS[pitfall.severity], lang)}`);
	out.push(`- **${pick(UI.symptom, lang)}**: ${text(pitfall.symptom)}`);
	out.push(`- **${pick(UI.cause, lang)}**: ${text(pitfall.cause)}`);
	out.push(`- **${pick(UI.fix, lang)}**: ${text(pitfall.fix)}`);
	out.push(`- **${pick(UI.autofix, lang)}**: ${text(pitfall.autofix ?? UI.noAutofix)}`);
	out.push(`- **${pick(UI.evidence, lang)}**: ${evidenceLabel(pitfall, lang)}`);
	out.push(`- **${pick(UI.confirmed, lang)}**: ${text(pitfall.evidence.where)}`);
	if (pitfall.evidence.reproduce) {
		out.push(`- **${pick(UI.reproduce, lang)}**: ${text(pitfall.evidence.reproduce)}`);
	}
	if (pitfall.references && pitfall.references.length > 0) {
		out.push(`- **${pick(UI.references, lang)}**:`);
		for (const url of pitfall.references) out.push(`  - ${url}`);
	}
	out.push("");

	const [before, ...otherBad] = pitfall.examples.bad;
	const [after, ...otherGood] = pitfall.examples.good;
	if (before) {
		out.push(`### ${pick(UI.before, lang)}`, "", ...exampleBlock(before, lang));
	}
	if (after) {
		out.push(`### ${pick(UI.after, lang)}`, "", ...exampleBlock(after, lang));
	}
	if (otherBad.length > 0) {
		out.push(`### ${pick(UI.otherBad, lang)}`, "");
		for (const example of otherBad) out.push(...exampleBlock(example, lang));
	}
	if (otherGood.length > 0) {
		out.push(`### ${pick(UI.otherGood, lang)}`, "");
		for (const example of otherGood) out.push(...exampleBlock(example, lang));
	}
	return `${out.join("\n").trimEnd()}\n`;
}

/** はまりどころの一覧と、1件ずつの説明。 */
export function formatPitfallGuide(lang: Lang, list: Pitfall[] = ALL_PITFALLS): string {
	const out: string[] = [];
	out.push(`# ${pick(UI.title, lang)}`);
	out.push("");
	out.push(`<!-- ${pick(UI.generated, lang)} -->`);
	out.push("");
	out.push(pick(UI.lead, lang));
	out.push("");
	out.push(pick(UI.why, lang));
	out.push("");
	out.push(
		`| ${pick(UI.check, lang)} | ${pick(UI.severity, lang)} | ${pick(UI.symptom, lang)} | ${pick(UI.evidence, lang)} |`,
	);
	out.push("| --- | --- | --- | --- |");
	for (const pitfall of list) {
		out.push(
			`| [\`${pitfall.id}\`](#${anchor(pitfall.id)}) | ${pick(SEVERITY_LABELS[pitfall.severity], lang)} | ${prose(firstSentence(pick(pitfall.symptom, lang), lang))} | ${evidenceLabel(pitfall, lang)} |`,
		);
	}
	out.push("");
	for (const pitfall of list) {
		out.push(formatPitfall(pitfall, lang));
	}
	return `${out.join("\n").trimEnd()}\n`;
}

/** 名前（`image-decode-wait`）か検査の名前（`pitfall/image-decode-wait`）から探す。 */
export function findPitfall(name: string, list: Pitfall[] = ALL_PITFALLS): Pitfall | null {
	const id = name.startsWith(PITFALL_PREFIX) ? name : `${PITFALL_PREFIX}${name}`;
	return list.find((pitfall) => pitfall.id === id) ?? null;
}
