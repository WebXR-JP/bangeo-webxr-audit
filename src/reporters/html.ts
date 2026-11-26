/**
 * 図解つきのHTMLレポート。外部ファイルを読み込まない1枚のHTMLとして書き出す。
 *
 * 画面の種類: 判定を見せる。
 * 骨格: 結論先出し（判定 → このプロジェクトが使うXR機能の図解 → 検査結果の内訳 → そのほかの機能）。
 */
import type { AuditReport } from "../audit.js";
import { BUDGET_REFERENCES } from "../core/budgets.js";
import { pick } from "../core/i18n.js";
import { categoryStatus } from "../core/report.js";
import {
	CATEGORIES,
	CATEGORY_TITLES,
	type CheckResult,
	type CheckStatus,
	EVIDENCE_LABELS,
	type Lang,
} from "../core/types.js";
import {
	FEATURE_GROUPS,
	FEATURE_REFERENCES,
	FEATURES,
	type FeatureInfo,
	featureCode,
} from "../features/catalog.js";
import { type FeatureState, type FeatureUsage, isInUse } from "../features/detect.js";
import { FIGURE_CSS, figure } from "./figures.js";
import { stackLabels } from "./text.js";

function esc(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

type Tone = "ok" | "warn" | "error" | "none";

const CHECK_BADGES: Record<CheckStatus, { mark: string; tone: Tone; ja: string; en: string }> = {
	pass: { mark: "✓", tone: "ok", ja: "合格", en: "Passed" },
	info: { mark: "i", tone: "none", ja: "補足", en: "Note" },
	warning: { mark: "⚠", tone: "warn", ja: "警告", en: "Warning" },
	error: { mark: "✕", tone: "error", ja: "エラー", en: "Error" },
	skipped: { mark: "–", tone: "none", ja: "対象外", en: "Not applicable" },
};

const STATE_BADGES: Record<
	FeatureState,
	{ mark: string; tone: Tone; ja: string; en: string; noteJa: string; noteEn: string }
> = {
	active: { mark: "✓", tone: "ok", ja: "使用中", en: "In use", noteJa: "", noteEn: "" },
	required: {
		mark: "✓",
		tone: "ok",
		ja: "必須として要求",
		en: "Requested as required",
		noteJa: "対応していない端末では、セッションを開始できません。",
		noteEn: "The session cannot start on devices that do not support it.",
	},
	optional: {
		mark: "✓",
		tone: "ok",
		ja: "任意として要求",
		en: "Requested as optional",
		noteJa: "対応している端末でだけ有効になります。",
		noteEn: "Enabled only on devices that support it.",
	},
	default: {
		mark: "✓",
		tone: "ok",
		ja: "既定で要求",
		en: "Requested by default",
		noteJa: "Three.jsのボタンが自動で要求しています。",
		noteEn: "Requested automatically by the Three.js button.",
	},
	unrequested: {
		mark: "?",
		tone: "warn",
		ja: "要求していない",
		en: "Not requested",
		noteJa: "コードでは使っていますが、セッション開始時に要求していないため動きません。",
		noteEn:
			"The code uses it, but it is not requested when the session starts, so it will not work.",
	},
	caution: {
		mark: "⚠",
		tone: "warn",
		ja: "XRでは避ける",
		en: "Avoid in XR",
		noteJa: "使っていますが、XRセッション中は無効にするのが基本です。",
		noteEn: "It is used, but the usual practice is to turn it off during XR sessions.",
	},
	unused: { mark: "–", tone: "none", ja: "未使用", en: "Not used", noteJa: "", noteEn: "" },
};

const UI = {
	reportTitle: { ja: "WebXR監査レポート", en: "WebXR audit report" },
	catalogTitle: { ja: "WebXR機能の図解", en: "WebXR features, illustrated" },
	catalogLead: {
		ja: "WebXRで使える機能を、何ができるのか、ユーザーにどう見えるのかという視点でまとめた一覧です。",
		en: "A guide to what each WebXR feature does and how it looks to the user.",
	},
	verdict: { ja: "判定", en: "Verdict" },
	errorHead: {
		ja: "このままではヘッドセットで正しく動きません",
		en: "As it stands, this will not work correctly in a headset",
	},
	warnHead: {
		ja: "動きますが、直しておきたい点があります",
		en: "It runs, but some points are worth fixing",
	},
	passHead: { ja: "大きな問題は見つかりませんでした", en: "No significant problems were found" },
	emptyHead: { ja: "検査できるコードが見つかりませんでした", en: "No code to audit was found" },
	errors: { ja: "エラー", en: "Errors" },
	warnings: { ja: "警告", en: "Warnings" },
	notes: { ja: "補足", en: "Notes" },
	fixable: { ja: "自動修正できる", en: "Auto-fixable" },
	fixLead: {
		ja: "機械的に直せる問題は、次のコマンドで修正できます。",
		en: "Problems with a mechanical fix can be repaired with this command.",
	},
	copy: { ja: "コピー", en: "Copy" },
	copied: { ja: "コピーしました", en: "Copied" },
	copyFailed: { ja: "選択しました", en: "Selected" },
	featuresHead: { ja: "このプロジェクトが使うXR機能", en: "XR features this project uses" },
	featuresLead: {
		ja: "コードから読み取った構成です。それぞれが何なのか、ユーザーにどう見えるのかを図で示します。",
		en: "Read from the code. Each figure shows what the feature is and how it looks to the user.",
	},
	// セッションを外側が開始するワールドでは、開始するコードがないのが普通。足りないとは言わない
	featuresEmpty: {
		ja: "XRセッションを開始するコードは、このプロジェクトの中にありません。セッションの開始をプラットフォームが受け持つ構成なら、このままで問題ありません。自分で開始する場合は、VRButton.createButton(renderer) を追加すると、没入型VRの入り口ができます。",
		en: "This project has no code that starts an XR session. That is fine when a platform starts the session for it. To start one yourself, add VRButton.createButton(renderer) to create an entry into immersive VR.",
	},
	featuresEmptyR3F: {
		ja: "XRセッションを開始するコードは、このプロジェクトの中にありません。セッションの開始をプラットフォームが受け持つ構成なら、このままで問題ありません。自分で開始する場合は、createXRStore() でストアを作り、<Canvas> の中に <XR store={store}> を置いて store.enterVR() を呼びます。",
		en: "This project has no code that starts an XR session. That is fine when a platform starts the session for it. To start one yourself, create a store with createXRStore(), put <XR store={store}> inside <Canvas> and call store.enterVR().",
	},
	defaultNoteR3F: {
		ja: "@react-three/xr が自動で要求しています。",
		en: "Requested automatically by @react-three/xr.",
	},
	forUser: { ja: "ユーザーには", en: "For the user" },
	inCode: { ja: "コードでは", en: "In code" },
	foundAt: { ja: "根拠", en: "Found at" },
	checksHead: { ja: "検査結果", en: "Check results" },
	checksLead: {
		ja: "カテゴリーごとの内訳です。指摘のある項目は開いた状態で表示しています。",
		en: "Broken down by category. Items with findings are expanded.",
	},
	findings: { ja: "件の指摘", en: "finding(s)" },
	items: { ja: "項目", en: "checks" },
	autoFix: { ja: "自動修正できます", en: "Auto-fixable" },
	evidence: { ja: "確かめ方", en: "Evidence" },
	skipped: { ja: "対象外の項目", en: "Checks that did not apply" },
	othersHead: { ja: "そのほかのXR機能", en: "Other XR features" },
	othersLead: {
		ja: "このプロジェクトでは使っていない機能です。体験を広げるときの参考にしてください。",
		en: "Features this project does not use. A reference for extending the experience.",
	},
	disclaimer: {
		ja: "この検査は実機での確認を置き換えるものではありません。見やすさ、快適さ、フレームレートは、ヘッドセットで確かめてください。",
		en: "This audit does not replace testing on a device. Verify legibility, comfort and frame rate in a headset.",
	},
	sources: { ja: "根拠にした資料", en: "References" },
	generated: { ja: "生成", en: "Generated by" },
	target: { ja: "対象", en: "Target" },
	sourcesCount: { ja: "ソース", en: "sources" },
} as const;

function badge(tone: Tone, mark: string, text: string): string {
	return `<span class="badge badge--${tone}"><span class="badge-mark" aria-hidden="true">${mark}</span>${esc(text)}</span>`;
}

function stage(feature: FeatureInfo, lang: Lang): string {
	return `<div class="figure-stage">${figure(feature.id, lang, pick(feature.name, lang))}</div>`;
}

function featureStrip(
	feature: FeatureInfo,
	usage: FeatureUsage,
	lang: Lang,
	index: number,
	r3f: boolean,
): string {
	const state = STATE_BADGES[usage.state];
	const group = FEATURE_GROUPS.find((item) => item.id === feature.group);
	const note =
		r3f && usage.state === "default"
			? pick(UI.defaultNoteR3F, lang)
			: lang === "ja"
				? state.noteJa
				: state.noteEn;
	const enable = r3f && feature.enableR3F ? feature.enableR3F : feature.enable;
	const evidence = usage.evidence
		.map(
			(item) =>
				`<li><code>${esc(`${item.file}:${item.line}`)}</code><span>${esc(item.text)}</span></li>`,
		)
		.join("");
	return `<article class="strip reveal" style="--d:${Math.min(index, 8)}">
${stage(feature, lang)}
<div class="strip-body">
<p class="kicker">${esc(group ? pick(group.title, lang) : "")}</p>
<h3>${esc(pick(feature.name, lang))} <code>${esc(featureCode(feature, r3f))}</code></h3>
<p class="state">${badge(state.tone, state.mark, lang === "ja" ? state.ja : state.en)}${note ? `<span class="state-note">${esc(note)}</span>` : ""}</p>
<p class="summary">${esc(pick(feature.summary, lang))}</p>
<dl class="facts">
<div><dt>${pick(UI.forUser, lang)}</dt><dd>${esc(pick(feature.experience, lang))}</dd></div>
<div><dt>${pick(UI.inCode, lang)}</dt><dd>${esc(pick(enable, lang))}</dd></div>
${evidence ? `<div><dt>${pick(UI.foundAt, lang)}</dt><dd><ul class="evidence">${evidence}</ul></dd></div>` : ""}
</dl>
</div>
</article>`;
}

function featureCard(feature: FeatureInfo, lang: Lang, r3f: boolean): string {
	return `<article class="card">
${stage(feature, lang)}
<h4>${esc(pick(feature.name, lang))} <code>${esc(featureCode(feature, r3f))}</code></h4>
<p class="summary">${esc(pick(feature.summary, lang))}</p>
<p class="experience">${esc(pick(feature.experience, lang))}</p>
</article>`;
}

function groupedCards(features: FeatureInfo[], lang: Lang, r3f = false): string {
	return FEATURE_GROUPS.map((group) => {
		const items = features.filter((feature) => feature.group === group.id);
		if (items.length === 0) return "";
		return `<div class="group">
<h3 class="group-title">${esc(pick(group.title, lang))}<span>${esc(pick(group.lead, lang))}</span></h3>
<div class="cards">${items.map((feature) => featureCard(feature, lang, r3f)).join("\n")}</div>
</div>`;
	}).join("\n");
}

function checkRow(check: CheckResult, lang: Lang): string {
	const status = CHECK_BADGES[check.status];
	const head = `${badge(status.tone, status.mark, lang === "ja" ? status.ja : status.en)}<span class="row-title">${esc(pick(check.rule.title, lang))}</span><code class="rule">${esc(check.rule.id)}</code>`;
	if (check.findings.length === 0) {
		return `<li class="row row--${check.status}"><div class="row-line">${head}</div></li>`;
	}
	const findings = check.findings
		.map((finding) => {
			const where = finding.location
				? `${finding.location.file}:${finding.location.line}:${finding.location.column}`
				: (finding.target ?? "");
			const tone = CHECK_BADGES[finding.severity];
			return `<li class="finding finding--${finding.severity}">
<p class="where"><span class="finding-mark" aria-hidden="true">${tone.mark}</span>${where ? `<code>${esc(where)}</code>` : ""}</p>
<p class="message">${esc(pick(finding.message, lang))}</p>
${finding.hint ? `<p class="hint">${esc(pick(finding.hint, lang))}</p>` : ""}
${finding.fix ? `<p class="fix"><strong>${pick(UI.autoFix, lang)}</strong> ${esc(pick(finding.fix.description, lang))}</p>` : ""}
</li>`;
		})
		.join("\n");
	// はまりどころは、どこまで確かめた話かを添える
	const pitfall = check.rule.pitfall;
	const evidence = pitfall
		? `\n<p class="why">${esc(
				lang === "ja"
					? `${pick(UI.evidence, lang)}: ${pick(EVIDENCE_LABELS[pitfall.evidence.level], lang)}（${pitfall.evidence.date}）。${pick(pitfall.evidence.where, lang)}`
					: `${pick(UI.evidence, lang)}: ${pick(EVIDENCE_LABELS[pitfall.evidence.level], lang)} (${pitfall.evidence.date}). ${pick(pitfall.evidence.where, lang)}`,
			)}</p>`
		: "";
	return `<li class="row row--${check.status}"><details open>
<summary>${head}</summary>
<div class="row-body">
<p class="why">${esc(pick(check.rule.description, lang))}</p>${evidence}
<ul class="findings">${findings}</ul>
</div>
</details></li>`;
}

function checksSection(report: AuditReport, lang: Lang): string {
	const blocks: string[] = [];
	const skipped: CheckResult[] = [];
	for (const category of CATEGORIES) {
		const all = report.checks.filter((check) => check.rule.category === category);
		const active = all.filter((check) => check.status !== "skipped");
		skipped.push(...all.filter((check) => check.status === "skipped"));
		if (active.length === 0) continue;
		const status = CHECK_BADGES[categoryStatus(all, category)];
		const count = active.reduce((sum, check) => sum + check.findings.length, 0);
		const ordered = [...active].sort(
			(a, b) => Number(b.findings.length > 0) - Number(a.findings.length > 0),
		);
		blocks.push(`<section class="cat">
<h3><span class="mark mark--${status.tone}" aria-hidden="true">${status.mark}</span>${esc(pick(CATEGORY_TITLES[category], lang))}<span class="cat-count">${count > 0 ? `${count}${lang === "ja" ? "" : " "}${pick(UI.findings, lang)} / ` : ""}${active.length}${lang === "ja" ? "" : " "}${pick(UI.items, lang)}</span></h3>
<ul class="rows">${ordered.map((check) => checkRow(check, lang)).join("\n")}</ul>
</section>`);
	}
	if (skipped.length > 0) {
		const rows = skipped
			.map(
				(check) =>
					`<li><span class="row-title">${esc(pick(check.rule.title, lang))}</span><span class="skip-reason">${esc(check.skipReason ? pick(check.skipReason, lang) : "")}</span></li>`,
			)
			.join("\n");
		blocks.push(
			`<details class="skipped"><summary>${pick(UI.skipped, lang)}（${skipped.length}）</summary><ul>${rows}</ul></details>`,
		);
	}
	return blocks.join("\n");
}

const CSS = `
/* BANGEO design · 骨格: 結論先出し → 図解の帯 → 表の行 → カード一覧 · 自己採点: 目的5 階層5 実装4 具体5 抑制4 変化5 */
:root{
--brand:#e11d48;--brand-hover:#be123c;--brand-soft:#fff1f2;--brand-text:#9f1239;--brand-ring:rgba(225,29,72,.28);
--bg:#fafaf9;--surface:#fff;--ink:#18181b;--sub:#52525b;--muted:#8a8a94;
--line:rgba(9,9,11,.08);--line-strong:rgba(9,9,11,.14);--line-figure:#c3c2b7;
--wash:#f6f6f4;--wash-strong:#e9e9e5;
--ok:#2a78d6;--ok-soft:#eaf2fc;--warn:#b45309;--warn-soft:#fdf3e4;--none:#c3c2b7;--on-solid:#fff;
--code-bg:#18181b;--code-ink:#fafaf9;
--ease:cubic-bezier(.16,1,.3,1);
--shadow:0 1px 2px rgba(9,9,11,.05),0 8px 24px -12px rgba(9,9,11,.12);
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.7 system-ui,-apple-system,"Segoe UI","Noto Sans JP",sans-serif;overflow-x:clip}
h1,h2,h3,h4{margin:0;letter-spacing:-.02em;line-height:1.3;overflow-wrap:anywhere;min-width:0}
p,ul,dl,dd{margin:0}
ul{padding:0;list-style:none}
code{font:500 .86em/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--wash);border:1px solid var(--line);border-radius:6px;padding:.08em .4em;overflow-wrap:anywhere}
a{color:var(--brand-text);text-underline-offset:3px}
a:hover{color:var(--brand-hover)}
a:focus-visible,summary:focus-visible,button:focus-visible{outline:none;box-shadow:0 0 0 3px var(--brand-ring);border-radius:8px}
.wrap{max-width:1040px;margin:0 auto;padding:0 20px}
.top{border-bottom:1px solid var(--line);background:var(--surface)}
.top .wrap{display:flex;flex-wrap:wrap;gap:4px 20px;align-items:baseline;justify-content:space-between;padding-top:14px;padding-bottom:14px}
.wordmark{font-weight:700;letter-spacing:-.01em;display:flex;align-items:center;gap:8px}
.wordmark::before{content:"";width:10px;height:10px;border-radius:3px;background:var(--brand)}
.meta{color:var(--sub);font-size:13px;overflow-wrap:anywhere;min-width:0}
main{padding:40px 0 72px;display:grid;grid-template-columns:minmax(0,1fr);gap:64px}
main>section{min-width:0}
section>h2{font-size:clamp(22px,3.4vw,28px);margin-bottom:6px}
.section-lead{color:var(--sub);max-width:46em;margin-bottom:24px}

/* 判定 */
.verdict{background:var(--surface);border:1px solid var(--line);border-radius:18px;box-shadow:var(--shadow);padding:clamp(22px,4vw,40px);position:relative;overflow:clip}
.verdict::before{content:"";position:absolute;inset:0 auto 0 0;width:6px;background:var(--none)}
.verdict--error::before{background:var(--warn)}
.verdict--warning::before{background:var(--warn);opacity:.45}
.verdict--pass::before{background:var(--ok)}
.eyebrow{font-size:13px;font-weight:700;color:var(--sub);letter-spacing:.04em}
.verdict h1{font-size:clamp(26px,5.2vw,44px);margin:6px 0 10px;max-width:18em}
.verdict .lead{color:var(--sub);max-width:44em}
.tally{display:flex;flex-wrap:wrap;gap:10px 36px;margin-top:26px;padding-top:22px;border-top:1px solid var(--line)}
.tally li{display:grid;gap:0;min-width:92px}
.tally b{font-size:clamp(30px,5vw,40px);line-height:1.1;letter-spacing:-.03em;font-weight:700}
.tally span{font-size:13px;color:var(--sub);font-weight:600}
.tally .is-zero b{color:var(--muted)}
.cmd{margin-top:26px}
.cmd p{font-size:14px;color:var(--sub);margin-bottom:8px}
.cmd-line{display:flex;gap:8px;align-items:stretch;max-width:560px}
.cmd-line code{flex:1;min-width:0;background:var(--code-bg);color:var(--code-ink);border:0;border-radius:12px;padding:12px 16px;font-size:14px;overflow-x:auto;white-space:nowrap}
.copy{flex:none;border:0;border-radius:12px;padding:0 18px;font:700 14px/1 inherit;background:var(--brand);color:var(--on-solid);cursor:pointer;white-space:nowrap;transition:background 160ms var(--ease),transform 160ms var(--ease)}
.copy:hover:not(:disabled){background:var(--brand-hover)}
.copy:active:not(:disabled){transform:scale(.98)}
.copy:disabled{opacity:.45;cursor:default}
.note-list{margin-top:22px;display:grid;gap:8px}
.note-list li{font-size:14px;color:var(--sub);padding-left:16px;position:relative}
.note-list li::before{content:"";position:absolute;left:0;top:.72em;width:6px;height:6px;border-radius:50%;background:var(--none)}

/* バッジ: 記号と文字を必ず添える */
.badge{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;line-height:1;padding:6px 10px;border-radius:999px;white-space:nowrap;border:1px solid transparent}
.badge-mark{font-weight:700}
.badge--ok{background:var(--ok-soft);color:var(--ok);border-color:transparent}
.badge--warn{background:var(--warn-soft);color:var(--warn)}
.badge--error{background:var(--warn);color:var(--on-solid)}
.badge--none{background:var(--wash);color:var(--sub);border-color:var(--line)}

/* 図 */
.figure-stage{background:var(--wash);border-radius:14px;padding:10px;display:grid;place-items:center;min-width:0}

/* 使っている機能: 図と説明を横に並べた帯 */
.strips{display:grid;gap:16px}
.strip{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;background:var(--surface);border:1px solid var(--line);border-radius:18px;box-shadow:var(--shadow);padding:16px}
@media (min-width:760px){.strip{grid-template-columns:minmax(0,340px) minmax(0,1fr);gap:28px;padding:18px 26px 18px 18px;align-items:center}}
.strip-body{min-width:0;display:grid;gap:8px}
.kicker{font-size:12.5px;font-weight:700;color:var(--muted)}
.strip h3{font-size:clamp(19px,2.6vw,23px);display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline}
.strip h3 code,.card h4 code{font-size:.6em;font-weight:600;letter-spacing:0}
.state{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.state-note{font-size:13.5px;color:var(--sub)}
.summary{font-weight:600}
.facts{display:grid;gap:8px;margin-top:6px;padding-top:12px;border-top:1px solid var(--line)}
.facts>div{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
@media (min-width:520px){.facts>div{grid-template-columns:7.5em minmax(0,1fr);gap:12px}}
.facts dt{font-size:13px;font-weight:700;color:var(--sub);padding-top:.15em}
.facts dd{font-size:14.5px;color:var(--ink);min-width:0;overflow-wrap:anywhere}
.evidence{display:grid;gap:4px}
.evidence li{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;font-size:13.5px}
.evidence span{color:var(--sub);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;overflow-wrap:anywhere;min-width:0}
.empty{background:var(--surface);border:1px dashed var(--line-strong);border-radius:18px;padding:24px;color:var(--sub)}

/* 検査結果: 行が主役 */
.cats{display:grid;gap:28px}
.cat h3{font-size:18px;display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin-bottom:10px}
.mark{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;font-size:13px;font-weight:700;flex:none}
.mark--ok{background:var(--ok-soft);color:var(--ok)}
.mark--warn{background:var(--warn-soft);color:var(--warn)}
.mark--error{background:var(--warn);color:var(--on-solid)}
.mark--none{background:var(--wash);color:var(--sub)}
.cat-count{font-size:13px;font-weight:600;color:var(--muted);letter-spacing:0;margin-left:auto}
.rows{background:var(--surface);border:1px solid var(--line);border-radius:16px;overflow:clip}
.row+.row{border-top:1px solid var(--line)}
.row-line,.row summary{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;padding:13px 16px}
.row summary{cursor:pointer;list-style:none;transition:background 160ms var(--ease)}
.row summary::-webkit-details-marker{display:none}
.row summary::after{content:"";margin-left:auto;width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(45deg);transition:transform 200ms var(--ease);flex:none}
.row details[open] summary::after{transform:rotate(-135deg)}
.row summary:hover{background:var(--wash)}
.row summary:active{background:var(--wash-strong)}
.row-title{font-weight:600;min-width:0;overflow-wrap:anywhere}
.rule{font-size:12px;color:var(--sub)}
.row--pass .row-title{color:var(--sub);font-weight:500}
.row-body{padding:0 16px 16px;display:grid;gap:12px}
.why{font-size:14px;color:var(--sub);max-width:60em}
.findings{display:grid;gap:10px}
.finding{border:1px solid var(--line);border-left:4px solid var(--none);border-radius:10px;padding:12px 14px;display:grid;gap:6px;background:var(--bg)}
.finding--error{border-left-color:var(--warn)}
.finding--warning{border-left-color:var(--warn);border-left-style:dashed}
.where{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px}
.finding-mark{font-weight:700;color:var(--warn);width:1em;text-align:center}
.finding--info .finding-mark{color:var(--sub)}
.message{font-weight:600;overflow-wrap:anywhere}
.hint{font-size:14.5px;color:var(--sub);padding-left:14px;border-left:2px solid var(--line-strong);overflow-wrap:anywhere}
.fix{font-size:13.5px;color:var(--ok)}
.fix strong{margin-right:6px}
.skipped{margin-top:4px;font-size:14px;color:var(--sub)}
.skipped summary{cursor:pointer;font-weight:600;padding:8px 4px;width:fit-content}
.skipped summary:hover{color:var(--ink)}
.skipped ul{display:grid;gap:6px;margin-top:8px;padding-left:4px}
.skipped li{display:grid;gap:0 16px;grid-template-columns:minmax(0,1fr)}
@media (min-width:720px){.skipped li{grid-template-columns:minmax(0,22em) minmax(0,1fr)}}
.skip-reason{color:var(--muted)}

/* そのほかの機能: カードの一覧 */
.groups{display:grid;gap:36px}
.group-title{font-size:17px;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin-bottom:12px}
.group-title span{font-size:13.5px;font-weight:500;color:var(--sub);letter-spacing:0}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr));gap:14px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:12px 12px 16px;display:grid;gap:8px;align-content:start;transition:box-shadow 240ms var(--ease),transform 240ms var(--ease)}
.card:hover{box-shadow:var(--shadow);transform:translateY(-2px)}
.card h4{font-size:16px;display:flex;flex-wrap:wrap;gap:4px 8px;align-items:baseline;padding:4px 4px 0}
.card p{padding:0 4px;font-size:14px}
.card .experience{color:var(--sub);font-weight:400}

footer{border-top:1px solid var(--line);background:var(--surface);padding:28px 0 40px;color:var(--sub);font-size:13.5px}
footer .wrap{display:grid;gap:14px}
footer ul{display:grid;gap:4px}
footer li{overflow-wrap:anywhere}

/* 出現 */
.reveal{animation:reveal 520ms var(--ease) both;animation-delay:calc(var(--d,0)*50ms)}
@keyframes reveal{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.reveal{animation:none}.card,.copy,.row summary{transition:none}.card:hover{transform:none}}
@media print{.copy{display:none}.card:hover{transform:none}body{background:var(--surface)}}
${FIGURE_CSS}`;

const SCRIPT = `(function(){
var stages=document.querySelectorAll('.figure-stage');
if('IntersectionObserver' in window){
var io=new IntersectionObserver(function(entries){entries.forEach(function(e){e.target.classList.toggle('is-paused',!e.isIntersecting);});},{rootMargin:'120px'});
stages.forEach(function(s){io.observe(s);});
}
var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if(!reduce){
document.querySelectorAll('[data-count]').forEach(function(el){
var to=Number(el.getAttribute('data-count'));if(!to)return;
var start=performance.now();el.textContent='0';
(function tick(now){var p=Math.min(1,(now-start)/520);el.textContent=String(Math.round(to*(1-Math.pow(1-p,3))));if(p<1)requestAnimationFrame(tick);})(start);
});
}
document.querySelectorAll('[data-copy]').forEach(function(button){
var label=button.textContent;
button.addEventListener('click',function(){
var text=button.getAttribute('data-copy');
var done=function(message){button.textContent=message;button.disabled=true;setTimeout(function(){button.textContent=label;button.disabled=false;},1600);};
var fallback=function(){var code=button.parentNode.querySelector('code');var range=document.createRange();range.selectNodeContents(code);var selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);done(button.getAttribute('data-fail'));};
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(function(){done(button.getAttribute('data-done'));},fallback);}else{fallback();}
});
});
})();`;

function page(lang: Lang, title: string, header: string, body: string, footer: string): string {
	return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="Bangeo WebXR Audit">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<header class="top"><div class="wrap">${header}</div></header>
<main class="wrap">
${body}
</main>
<footer><div class="wrap">${footer}</div></footer>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

function references(lang: Lang): string {
	const links = [
		BUDGET_REFERENCES.metaPerf,
		BUDGET_REFERENCES.metaWebxrPerf,
		BUDGET_REFERENCES.metaDisplay,
		BUDGET_REFERENCES.metaComfort,
		FEATURE_REFERENCES.mixedReality,
		BUDGET_REFERENCES.dmm,
	];
	return `<div><strong>${pick(UI.sources, lang)}</strong><ul>${links.map((url) => `<li><a href="${esc(url)}" rel="noreferrer">${esc(url)}</a></li>`).join("")}</ul></div>`;
}

function formatDate(iso: string, lang: Lang): string {
	try {
		return new Intl.DateTimeFormat(lang === "ja" ? "ja-JP" : "en-US", { dateStyle: "long" }).format(
			new Date(iso),
		);
	} catch {
		return iso.slice(0, 10);
	}
}

export function formatHtml(report: AuditReport, lang: Lang): string {
	const { errors, warnings, infos, fixable } = report.summary;
	const level =
		report.checks.length === 0 ? "empty" : errors > 0 ? "error" : warnings > 0 ? "warning" : "pass";
	const headline =
		level === "error"
			? UI.errorHead
			: level === "warning"
				? UI.warnHead
				: level === "pass"
					? UI.passHead
					: UI.emptyHead;
	const lead =
		lang === "ja"
			? level === "error"
				? `エラーが${errors}件あります。セッションの開始や描画、強い不快感につながる問題です。`
				: level === "warning"
					? `エラーはありません。警告が${warnings}件あり、実機で使いにくさや負荷として現れる可能性があります。`
					: level === "pass"
						? "ソースコードから検出できる範囲では、問題は見つかりませんでした。"
						: "Three.jsを使うコードが見つからなかったため、検査を行っていません。"
			: level === "error"
				? `There ${errors === 1 ? "is 1 error" : `are ${errors} errors`}: problems that affect starting the session, rendering, or cause strong discomfort.`
				: level === "warning"
					? `No errors. ${warnings} warning${warnings === 1 ? "" : "s"} may show up on a device as usability or performance problems.`
					: level === "pass"
						? "Nothing was found within what can be detected from the source code."
						: "No Three.js code was found, so nothing was audited.";

	const tally = [
		{ value: errors, label: `✕ ${pick(UI.errors, lang)}` },
		{ value: warnings, label: `⚠ ${pick(UI.warnings, lang)}` },
		{ value: infos, label: `i ${pick(UI.notes, lang)}` },
		{ value: fixable, label: pick(UI.fixable, lang) },
	]
		.map(
			(item) =>
				`<li${item.value === 0 ? ' class="is-zero"' : ""}><b data-count="${item.value}">${item.value}</b><span>${esc(item.label)}</span></li>`,
		)
		.join("");

	const command = "npx bangeo webxr audit --fix";
	const fixBlock =
		fixable > 0
			? `<div class="cmd"><p>${pick(UI.fixLead, lang)}</p><div class="cmd-line"><code>${command}</code><button class="copy" type="button" data-copy="${command}" data-done="${pick(UI.copied, lang)}" data-fail="${pick(UI.copyFailed, lang)}">${pick(UI.copy, lang)}</button></div></div>`
			: "";
	const notes = [...report.notes.map((note) => pick(note, lang))];
	const noteBlock =
		notes.length > 0
			? `<ul class="note-list">${notes.map((note) => `<li>${esc(note)}</li>`).join("")}</ul>`
			: "";

	const verdict = `<section class="verdict verdict--${level} reveal">
<p class="eyebrow">${pick(UI.verdict, lang)}</p>
<h1>${pick(headline, lang)}</h1>
<p class="lead">${esc(lead)}</p>
${report.checks.length > 0 ? `<ul class="tally">${tally}</ul>` : ""}
${fixBlock}
${noteBlock}
</section>`;

	const r3f = report.three.reactThreeFiber;
	const usageById = new Map(report.features.map((usage) => [usage.id, usage]));
	const inUse = FEATURES.filter((feature) => {
		const usage = usageById.get(feature.id);
		return usage ? isInUse(usage) : false;
	});
	const others = FEATURES.filter((feature) => !inUse.includes(feature));

	const featureSection = `<section id="features">
<h2>${pick(UI.featuresHead, lang)}</h2>
<p class="section-lead">${pick(UI.featuresLead, lang)}</p>
${
	inUse.length > 0
		? `<div class="strips">${inUse.map((feature, index) => featureStrip(feature, usageById.get(feature.id) as FeatureUsage, lang, index, r3f)).join("\n")}</div>`
		: `<p class="empty">${esc(pick(r3f ? UI.featuresEmptyR3F : UI.featuresEmpty, lang))}</p>`
}
</section>`;

	const checks =
		report.checks.length > 0
			? `<section id="checks">
<h2>${pick(UI.checksHead, lang)}</h2>
<p class="section-lead">${pick(UI.checksLead, lang)}</p>
<div class="cats">${checksSection(report, lang)}</div>
</section>`
			: "";

	const catalog =
		others.length > 0
			? `<section id="catalog">
<h2>${pick(UI.othersHead, lang)}</h2>
<p class="section-lead">${pick(UI.othersLead, lang)}</p>
<div class="groups">${groupedCards(others, lang, r3f)}</div>
</section>`
			: "";

	const meta = [`${pick(UI.target, lang)}: ${report.target}`, ...stackLabels(report)];
	meta.push(`${pick(UI.sourcesCount, lang)} ${report.files.sources}`);
	meta.push(formatDate(report.generatedAt, lang));

	return page(
		lang,
		`${pick(UI.reportTitle, lang)} — ${report.target}`,
		`<p class="wordmark">${esc(report.tool.name)}</p><p class="meta">${esc(meta.join(" · "))}</p>`,
		[verdict, featureSection, checks, catalog].filter(Boolean).join("\n"),
		`<p>${pick(UI.disclaimer, lang)}</p>${references(lang)}<p>${pick(UI.generated, lang)}: ${esc(report.tool.name)} ${esc(report.tool.version)}</p>`,
	);
}

/** 監査結果を含まない、機能の図解だけのページ。説明資料やチュートリアルに使う。 */
export function formatFeatureCatalogHtml(
	lang: Lang,
	tool: { name: string; version: string },
): string {
	const intro = `<section class="verdict reveal">
<p class="eyebrow">${esc(tool.name)}</p>
<h1>${pick(UI.catalogTitle, lang)}</h1>
<p class="lead">${pick(UI.catalogLead, lang)}</p>
</section>`;
	const body = `<section id="catalog"><div class="groups">${groupedCards(FEATURES, lang)}</div></section>`;
	return page(
		lang,
		pick(UI.catalogTitle, lang),
		`<p class="wordmark">${esc(tool.name)}</p><p class="meta">${esc(pick(UI.catalogTitle, lang))}</p>`,
		`${intro}\n${body}`,
		`${references(lang)}<p>${pick(UI.generated, lang)}: ${esc(tool.name)} ${esc(tool.version)}</p>`,
	);
}
