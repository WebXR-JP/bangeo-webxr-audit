/**
 * WebXRの機能を説明する、動く図。
 *
 * すべてインラインSVGとCSSアニメーションで描く（外部ファイルなし）。
 * 各図は「静止した状態でも意味が通じる絵」を基本の見た目にして、アニメーションはそこへ至る過程を足している。
 * そのため prefers-reduced-motion でアニメーションを止めても、説明として成立する。
 *
 * 色の役割:
 * - ink  : 人や端末など、図の主役ではないが形を示す線
 * - soft : 現実の部屋や家具
 * - hot  : その機能が扱うもの（ブランド色）
 */
import type { Lang } from "../core/types.js";

const VIEW = 'viewBox="10 8 300 194"';

type T = (ja: string, en: string) => string;

/** 足元を (x, y) に置いた、立っている人。既定で右を向き、ヘッドセットをかぶっている。 */
function person(x: number, y: number, options: { headset?: boolean; flip?: boolean } = {}): string {
	const visorX = options.flip ? x - 11 : x - 1;
	const visor =
		options.headset === false
			? ""
			: `<rect class="ink-fill" x="${visorX}" y="${y - 73}" width="12" height="8" rx="3"/>`;
	return `<g class="person"><circle class="ink paper" cx="${x}" cy="${y - 68}" r="9"/>${visor}<rect class="ink paper" x="${x - 7}" y="${y - 57}" width="14" height="30" rx="7"/><path class="ink" d="M${x - 3} ${y - 28}L${x - 6} ${y}M${x + 3} ${y - 28}L${x + 6} ${y}"/></g>`;
}

/** 床を示すひし形。 */
function floor(cx = 160, cy = 168, rx = 120, ry = 28): string {
	return `<polygon class="soft wash" points="${cx - rx},${cy} ${cx},${cy - ry} ${cx + rx},${cy} ${cx},${cy + ry}"/>`;
}

/** 下の頂点を (x, y) に置いた立方体。 */
function cube(x: number, y: number, s: number, cls = "hot tint"): string {
	const h = s / 2;
	return `<g class="cube"><polygon class="${cls}" points="${x - s},${y - h} ${x},${y} ${x},${y - s} ${x - s},${y - s - h}"/><polygon class="${cls}" points="${x + s},${y - h} ${x},${y} ${x},${y - s} ${x + s},${y - s - h}"/><polygon class="${cls}" points="${x},${y - s} ${x + s},${y - s - h} ${x},${y - 2 * s} ${x - s},${y - s - h}"/></g>`;
}

/** 指を、白抜きのカプセル形で描く。 */
function finger(d: string, cls: string): string {
	return `<g class="${cls}"><path class="ink thick" d="${d}"/><path class="finger-in" d="${d}"/><circle class="hot-fill" cx="${d.split("L")[1]?.split(" ")[0]}" cy="${d.split("L")[1]?.split(" ")[1]}" r="2.6"/></g>`;
}

function label(x: number, y: number, text: string, cls = ""): string {
	return `<text x="${x}" y="${y}" class="${cls}">${text}</text>`;
}

const FIGURES: Record<string, (t: T) => string> = {
	"immersive-vr": () => `
<g class="vr-real"><path class="soft" d="M34 168H286M40 168V128H78V168M40 128l6-8h38l-6 8M84 120v40M262 168V104M250 104h24l-6-16h-12z"/></g>
<ellipse class="hot thin vr-ground" cx="160" cy="168" rx="100" ry="14"/>
<path class="hot vr-dome" pathLength="1" d="M60 168A100 100 0 0 1 260 168"/>
<path class="hot thin vr-dome" pathLength="1" d="M78 112Q160 138 242 112"/>
<g class="vr-obj" style="--i:0">${cube(102, 132, 9)}</g>
<g class="vr-obj" style="--i:1"><polygon class="hot tint" points="216,118 230,118 223,104"/></g>
<g class="vr-obj" style="--i:2"><circle class="hot tint" cx="204" cy="140" r="6"/></g>
${person(160, 168)}`,

	"immersive-ar": (t) => `
<path class="soft" d="M34 168H286M186 132H276M194 132V168M268 132V168M256 132V112M248 112h16l-4-12h-8z"/>
<path class="ink dashed ar-gaze" d="M124 98L202 116"/>
<g class="ar-pop">${cube(218, 132, 13)}</g>
${label(250, 92, t("現実", "real"))}
${label(196, 92, t("仮想", "virtual"), "lbl-hot ar-gaze")}
${person(110, 168)}`,

	inline: () => `
<rect class="soft paper" x="56" y="24" width="208" height="152" rx="12"/>
<rect class="wash-fill" x="74" y="40" width="92" height="7" rx="3.5"/>
<rect class="wash-fill" x="74" y="54" width="140" height="5" rx="2.5"/>
<rect class="tint" x="74" y="68" width="172" height="76" rx="8"/>
<g class="in-spin">${cube(160, 128, 20)}</g>
<rect class="wash-fill" x="74" y="154" width="120" height="5" rx="2.5"/>
<rect class="wash-fill" x="74" y="164" width="84" height="5" rx="2.5"/>`,

	"local-floor": (t) => `
${floor()}
<ellipse class="hot pulse" cx="160" cy="168" rx="18" ry="6"/>
<circle class="hot-fill" cx="160" cy="168" r="3"/>
<path class="hot lf-ruler" pathLength="1" d="M210 168V100"/>
<path class="hot" d="M204 168h12M204 100h12"/>
<path class="ink dashed lf-eye" d="M172 100h30"/>
${label(222, 172, "y = 0", "lbl-hot")}
${label(222, 104, t("目の高さ", "eye height"), "lf-eye")}
${person(160, 168)}`,

	local: (t) => `
<path class="soft dashed" d="M52 168H268"/>
<path class="soft" d="M136 142h30M141 142v26M161 142v26"/>
<path class="ink" d="M150 138h22v30"/>
<rect class="ink paper" x="143" y="109" width="14" height="30" rx="7"/>
<g class="lo-head"><circle class="ink paper" cx="150" cy="98" r="9"/><rect class="ink-fill" x="149" y="93" width="12" height="8" rx="3"/></g>
<circle class="hot pulse" cx="150" cy="98" r="15"/>
<path class="hot" d="M141 98h18M150 89v18"/>
${label(172, 82, t("原点 = 開始時の頭の位置", "origin = head at start"), "lbl-hot")}
${label(190, 186, t("床の高さは不明", "floor height unknown"))}`,

	"bounded-floor": () => `
${floor()}
<path class="hot thin bf-wall-l" d="M74 166V124M92 184V142M74 124l18 18M74 145l18 18"/>
<path class="hot thin bf-wall-r" d="M246 152V110M262 172V130M246 110l16 20M246 131l16 20"/>
<polygon class="hot dashed tint" points="74,166 150,146 246,152 262,172 178,190 92,184"/>
<g class="bf-walk">${person(160, 170)}</g>`,

	unbounded: () => `
<path class="soft" d="M20 168H300"/>
<path class="soft ub-dash" d="M20 181H300"/>
<g class="ub-pass"><path class="soft" d="M250 168V140M238 140a12 14 0 1 1 24 0zM350 168V118h26v50"/></g>
<path class="hot dashed ub-trail" d="M30 168H150"/>
<g class="ub-origin"><ellipse class="hot" cx="150" cy="168" rx="12" ry="4"/><circle class="hot-fill" cx="150" cy="168" r="3"/></g>
<g class="ub-bob">${person(160, 168)}</g>`,

	viewer: (t) => `
<path class="soft" d="M34 168H286"/>
<rect class="ink paper" x="113" y="111" width="14" height="30" rx="7"/>
<path class="ink" d="M117 140l-3 28M123 140l3 28"/>
<g class="vw-look"><path class="ink dashed" d="M134 100h40"/><rect class="hot tint" x="176" y="86" width="46" height="28" rx="6"/><path class="hot thin" d="M184 96h30M184 104h20"/><circle class="ink paper" cx="120" cy="100" r="9"/><rect class="ink-fill" x="119" y="95" width="12" height="8" rx="3"/></g>
${label(160, 190, t("頭と一緒に動く", "moves with the head"), "mid")}`,

	controllers: () => `
<rect class="soft" x="212" y="118" width="48" height="48" rx="10"/>
<rect class="ink paper ct-target" x="212" y="60" width="48" height="48" rx="10"/>
<path class="hot ct-check" d="M226 84l7 7 14-15"/>
<circle class="hot ct-ripple" cx="236" cy="84" r="10"/>
<g class="ct-aim"><path class="hot" d="M90 118L236 84"/><circle class="ink paper" cx="78" cy="128" r="13"/><rect class="ink paper" x="70" y="136" width="14" height="34" rx="7" transform="rotate(22 77 153)"/><rect class="ct-trigger" x="86" y="141" width="5" height="11" rx="2.5" transform="rotate(22 77 153)"/></g>
${label(236, 50, "select", "lbl-hot mid ct-check")}`,

	"hand-tracking": (t) => {
		// 片手25か所の関節。手首、親指4、ほかの指は5ずつ。
		const fingers: Array<Array<[number, number]>> = [
			[
				[84, 146],
				[68, 134],
				[58, 120],
				[52, 108],
			],
			[
				[100, 144],
				[92, 116],
				[88, 94],
				[86, 78],
				[85, 64],
			],
			[
				[108, 141],
				[108, 110],
				[108, 86],
				[108, 68],
				[108, 52],
			],
			[
				[116, 143],
				[124, 114],
				[128, 90],
				[130, 74],
				[131, 60],
			],
			[
				[123, 148],
				[138, 124],
				[146, 104],
				[150, 92],
				[153, 80],
			],
		];
		const wrist: [number, number] = [108, 172];
		const bones = fingers
			.map((finger) => `M${wrist[0]} ${wrist[1]}${finger.map(([x, y]) => `L${x} ${y}`).join("")}`)
			.join("");
		const joints = [[wrist], ...fingers]
			.flatMap((finger, f) =>
				finger.map(
					([x, y], j) =>
						`<circle class="hot-fill ht-joint" cx="${x}" cy="${y}" r="2.8" style="--i:${f === 0 ? 0 : j + 1}"/>`,
				),
			)
			.join("");
		return `
<g class="ht-hand"><path class="ink" d="${bones}"/><path class="ink" d="M92 116L108 110L124 114L138 124"/>${joints}</g>
<g class="ht-pinch">${finger("M196 38L224 55", "ht-index")}${finger("M196 86L224 69", "ht-thumb")}<circle class="hot ht-ripple" cx="230" cy="62" r="8"/></g>
${label(252, 58, t("つまむ", "pinch"))}
${label(252, 72, "= select", "lbl-hot")}
<rect class="ink paper ht-button" x="238" y="128" width="52" height="24" rx="8"/>
${finger("M186 151L222 141", "ht-poke")}
${label(264, 172, t("直接押す", "touch"), "mid")}`;
	},

	"plane-detection": () => `
<polygon class="soft" points="40,150 160,104 160,34 40,80"/>
<polygon class="soft" points="160,104 280,150 280,80 160,34"/>
<polygon class="soft" points="40,150 160,104 280,150 160,196"/>
<polygon class="hot tint pd-plane" style="--i:0" points="40,150 160,104 160,34 40,80"/>
<polygon class="hot tint pd-plane" style="--i:1" points="40,150 160,104 280,150 160,196"/>
<polygon class="hot tint pd-plane" style="--i:3" points="160,104 280,150 280,80 160,34"/>
<path class="soft paper" d="M160 150l30 11.5v16l-30-11.5zM220 150l-30 11.5v16l30-11.5z"/>
<polygon class="soft paper" points="160,150 190,138.5 220,150 190,161.5"/>
<polygon class="hot tint pd-plane" style="--i:2" points="160,150 190,138.5 220,150 190,161.5"/>
${label(84, 100, "wall", "lbl-hot mid pd-plane pd-text")}
${label(112, 172, "floor", "lbl-hot mid pd-plane pd-text")}
${label(190, 132, "table", "lbl-hot mid pd-plane pd-text")}
<rect class="pd-scan" x="38" y="28" width="3" height="170" rx="1.5"/>`,

	"mesh-detection": () => {
		const points: Array<[number, number]> = [
			[110, 96],
			[160, 96],
			[210, 96],
			[76, 124],
			[120, 126],
			[160, 124],
			[200, 126],
			[244, 124],
			[70, 150],
			[110, 152],
			[160, 150],
			[210, 152],
			[250, 150],
			[70, 168],
			[130, 168],
			[190, 168],
			[250, 168],
		];
		const dots = points
			.map(([x, y]) => `<circle class="hot-fill md-dot" cx="${x}" cy="${y}" r="2"/>`)
			.join("");
		return `
<path class="soft wash" d="M70 150Q70 96 110 96H210Q250 96 250 150V168H70z"/>
<path class="hot thin md-mesh" pathLength="1" d="M110 96L76 124L120 126L110 96L160 96L120 126L160 124L160 96L210 96L160 124L200 126L210 96L244 124L200 126M76 124L70 150L110 152L76 124M120 126L110 152L160 150L120 126M160 124L160 150L210 152L160 124M200 126L210 152L250 150L244 124M70 150L70 168L130 168L110 152L70 168M130 168L160 150L190 168L130 168M190 168L210 152L250 168L190 168M250 150L250 168"/>
${dots}
<circle class="ink paper md-ball" cx="160" cy="88" r="8"/>`;
	},

	"hit-test": () => `
${floor()}
<path class="hot dashed ht-ray" pathLength="1" d="M98 100L214 172"/>
<g class="hit-reticle"><ellipse class="hot" cx="214" cy="172" rx="18" ry="6"/><circle class="hot-fill" cx="214" cy="172" r="2.5"/></g>
<g class="hit-place">${cube(214, 172, 12)}</g>
${person(86, 168)}`,

	anchors: (t) => `
<g class="an-drift"><path class="soft thin" d="M40 60H280M40 84H280M40 108H280M60 44V124M110 44V124M160 44V124M210 44V124M260 44V124"/><g>${cube(204, 132, 12, "ink dashed paper")}</g></g>
<path class="soft" d="M66 132H254M78 132V168M242 132V168"/>
<ellipse class="hot pulse" cx="116" cy="133" rx="20" ry="5"/>
${cube(116, 132, 12)}
${label(116, 156, t("アンカーあり", "anchored"), "lbl-hot mid")}
${label(204, 156, t("アンカーなし", "no anchor"), "mid")}
${label(160, 186, t("空間の認識が補正されても動かない", "stays put when tracking is corrected"), "mid")}`,

	"depth-sensing": (t) => `
<path class="soft" d="M24 168H146M174 168H296"/>
<rect class="soft wash" x="72" y="64" width="26" height="104" rx="4"/>
<circle class="hot-fill ds-ball" cx="46" cy="128" r="12"/>
<circle class="hot-fill ds-ball" cx="196" cy="128" r="12"/>
<rect class="soft wash" x="222" y="64" width="26" height="104" rx="4"/>
${label(85, 190, t("なし: 手前に描かれる", "off: drawn in front"), "mid")}
${label(235, 190, t("あり: 後ろに隠れる", "on: hidden behind"), "lbl-hot mid")}`,

	"light-estimation": (t) => `
<path class="soft" d="M34 168H286"/>
<ellipse class="le-shadow" cx="160" cy="168" rx="36" ry="6"/>
<circle class="hot tint" cx="160" cy="132" r="32"/>
<ellipse class="le-glint" cx="160" cy="116" rx="10" ry="7"/>
<g class="le-light"><circle class="ink paper" cx="160" cy="42" r="9"/><path class="ink" d="M160 26v-6M160 58v6M144 42h-6M176 42h6M149 31l-4-4M171 31l4-4M149 53l-4 4M171 53l4 4"/></g>
${label(160, 192, t("陰影と影が現実の照明に揃う", "shading follows the real light"), "mid")}`,

	"dom-overlay": () => `
<rect class="ink paper" x="104" y="14" width="112" height="172" rx="14"/>
<g class="do-scene"><path class="soft" d="M120 132H200M130 132v22M190 132v22"/>${cube(160, 132, 14)}</g>
<rect class="wash-fill" x="118" y="28" width="56" height="12" rx="6"/>
<g class="do-button"><rect class="ink-fill" x="124" y="152" width="72" height="22" rx="11"/><rect class="paper" x="142" y="161" width="36" height="4" rx="2"/></g>
<circle class="hot do-tap" cx="160" cy="163" r="9"/>
<path class="ink dashed" d="M198 163h28M176 108h50"/>
${label(232, 167, "HTML")}
${label(232, 112, "3D", "lbl-hot")}`,

	layers: (t) => `
<rect class="soft wash" x="34" y="44" width="116" height="96" rx="10"/>
<g class="ly-blur"><path class="ink thick" d="M52 72h80M52 92h64M52 112h72"/></g>
<g class="ly-front"><rect class="hot paper" x="170" y="44" width="116" height="96" rx="10"/><path class="ink" d="M188 72h80M188 92h64M188 112h72"/></g>
${label(92, 164, t("3D描画の中の文字", "text inside the 3D render"), "mid")}
${label(228, 164, t("レイヤーの文字", "text on a layer"), "lbl-hot mid")}`,

	postprocessing: (t) => `
<rect class="ink paper" x="30" y="58" width="46" height="32" rx="6"/>
<rect class="ink paper" x="30" y="98" width="46" height="32" rx="6"/>
${label(53, 78, "L", "mid")}
${label(53, 118, "R", "mid")}
<path class="ink" d="M84 94h18m-6-6l6 6-6 6"/>
<g class="pp-pass" style="--i:0"><rect x="112" y="74" width="46" height="40" rx="8"/>${label(135, 98, "1", "lbl-hot mid")}</g>
<g class="pp-pass" style="--i:1"><rect x="168" y="74" width="46" height="40" rx="8"/>${label(191, 98, "2", "lbl-hot mid")}</g>
<g class="pp-pass" style="--i:2"><rect x="224" y="74" width="46" height="40" rx="8"/>${label(247, 98, "3", "lbl-hot mid")}</g>
${label(191, 60, t("効果の数だけ、画面全体を描き直す", "the whole image is redrawn per effect"), "mid")}
<rect class="wash-fill" x="30" y="150" width="260" height="12" rx="6"/>
<rect class="hot-fill pp-bar" x="30" y="150" width="260" height="12" rx="6"/>
<path class="ink dashed" d="M196 140v32"/>
${label(196, 188, t("1フレームに使える時間", "time available per frame"), "mid")}`,

	antialias: (t) => `
<polygon class="ink-fill aa-jag" points="40,150 40,138 52,138 52,126 64,126 64,114 76,114 76,102 88,102 88,90 100,90 100,78 112,78 112,66 124,66 124,150"/>
<polygon class="ink-fill" points="196,150 280,66 280,150"/>
<path class="hot" d="M196 150L280 66"/>
${label(82, 176, t("無効: ギザギザ", "off: jagged"), "mid")}
${label(238, 176, t("有効: なめらか", "on: smooth"), "lbl-hot mid")}`,

	foveation: (t) => `
<rect class="soft paper" x="40" y="30" width="240" height="130" rx="12"/>
<path class="soft thin" d="M80 30V160M120 30V160M160 30V160M200 30V160M240 30V160M40 62H280M40 95H280M40 128H280"/>
<g class="fv-center"><rect class="hot paper" x="115" y="65" width="90" height="60" rx="6"/><path class="hot thin" d="M125 65V125M135 65V125M145 65V125M155 65V125M165 65V125M175 65V125M185 65V125M195 65V125M115 75H205M115 85H205M115 95H205M115 105H205M115 115H205"/></g>
<circle class="hot fv-ring" cx="160" cy="95" r="34"/>
${label(160, 182, t("中央はくっきり、周辺は粗く", "sharp in the centre, coarse at the edges"), "mid")}`,

	shadows: (t) => `
<path class="soft" d="M34 150H286"/>
<polygon class="sh-shadow" points="170,150 188,141 252,150 234,159"/>
<path class="ink dashed sh-ray" d="M80 56L170 114M80 56L250 150"/>
${cube(170, 150, 18)}
<g class="sh-light"><circle class="ink paper" cx="70" cy="48" r="9"/><path class="ink" d="M70 32v-6M70 64v6M54 48h-6M86 48h6M59 37l-4-4M81 37l4-4M59 59l-4 4M81 59l4 4"/></g>
${label(160, 186, t("ライトから見て、もう一度描く", "drawn again from the light"), "mid")}`,
};

export function hasFigure(id: string): boolean {
	return id in FIGURES;
}

/** 機能の図をSVGとして返す。 */
export function figure(id: string, lang: Lang, title: string): string {
	const draw = FIGURES[id];
	if (!draw) return "";
	const t: T = (ja, en) => (lang === "ja" ? ja : en);
	const safeTitle = title.replace(/[<>&"]/g, "");
	return `<svg class="fig fig-${id}" ${VIEW} role="img" aria-label="${safeTitle}" xmlns="http://www.w3.org/2000/svg">${draw(t).trim()}</svg>`;
}

/** 図の線と動きを決めるCSS。レポートの配色トークン（--ink など）を使う。 */
export const FIGURE_CSS = `
.fig{display:block;width:100%;height:auto;overflow:visible}
.fig *{animation-fill-mode:backwards}
.fig .ink{fill:none;stroke:var(--ink);stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.fig .soft{fill:none;stroke:var(--line-figure);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fig .hot{fill:none;stroke:var(--brand);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.fig .thin{stroke-width:1.1}
.fig .thick{stroke-width:12}
.fig .finger-in{fill:none;stroke:var(--surface);stroke-width:8.5;stroke-linecap:round}
.fig .dashed{stroke-dasharray:5 5}
.fig .paper{fill:var(--surface)}
.fig .wash{fill:var(--wash)}
.fig .tint{fill:var(--brand-soft)}
.fig .wash-fill{fill:var(--wash-strong)}
.fig .ink-fill{fill:var(--ink)}
.fig .hot-fill{fill:var(--brand)}
.fig text{font:600 11px/1 system-ui,-apple-system,"Segoe UI","Noto Sans JP",sans-serif;fill:var(--muted);letter-spacing:0}
.fig text.lbl-hot{fill:var(--brand-text)}
.fig text.mid{text-anchor:middle}
.fig .pulse,.fig .cube,.fig [class*="-pop"],.fig [class*="-place"]{transform-box:fill-box;transform-origin:50% 100%}
.fig .pulse{transform-origin:50% 50%;animation:fig-pulse 2.4s var(--ease) infinite}
@keyframes fig-pulse{0%{transform:scale(.7);opacity:.9}70%,100%{transform:scale(1.25);opacity:0}}

/* immersive-vr: ドームが閉じ、現実が見えなくなる */
.fig .vr-real{opacity:.16;animation:vr-real 7s ease-in-out infinite}
.fig .vr-dome{stroke-dasharray:1;stroke-dashoffset:0;animation:vr-dome 7s var(--ease) infinite}
.fig .vr-ground{animation:vr-fade 7s ease-in-out infinite}
.fig .vr-obj{animation:vr-obj 7s var(--ease) infinite;animation-delay:calc(var(--i)*140ms)}
@keyframes vr-real{0%,12%{opacity:1}36%,90%{opacity:.16}100%{opacity:1}}
@keyframes vr-dome{0%,10%{stroke-dashoffset:1;opacity:1}36%,90%{stroke-dashoffset:0;opacity:1}98%,100%{stroke-dashoffset:0;opacity:0}}
@keyframes vr-fade{0%,10%{opacity:0}36%,90%{opacity:1}98%,100%{opacity:0}}
@keyframes vr-obj{0%,34%{opacity:0;transform:translateY(6px)}46%{opacity:1;transform:translateY(0)}68%{transform:translateY(-4px)}90%{opacity:1;transform:translateY(0)}98%,100%{opacity:0}}

/* immersive-ar: 現実はそのまま、仮想の物が現れる */
.fig .ar-pop{animation:ar-pop 6s var(--ease) infinite}
.fig .ar-gaze{animation:ar-gaze 6s ease-in-out infinite}
@keyframes ar-pop{0%,18%{transform:scale(0);opacity:0}32%{transform:scale(1);opacity:1}60%{transform:scale(1) translateY(-3px)}88%{transform:scale(1);opacity:1}96%,100%{transform:scale(0);opacity:0}}
@keyframes ar-gaze{0%,24%{opacity:0}36%,88%{opacity:1}96%,100%{opacity:0}}

/* inline: ページの中で回る */
.fig .in-spin{transform-box:fill-box;transform-origin:50% 50%;animation:in-spin 5s ease-in-out infinite}
@keyframes in-spin{0%,100%{transform:rotate(-7deg) scaleX(1)}50%{transform:rotate(7deg) scaleX(.8)}}

/* local-floor: 床から目の高さまで */
.fig .lf-ruler{stroke-dasharray:1;animation:lf-ruler 5s var(--ease) infinite}
.fig .lf-eye{animation:lf-eye 5s ease-in-out infinite}
@keyframes lf-ruler{0%,10%{stroke-dashoffset:1}42%,100%{stroke-dashoffset:0}}
@keyframes lf-eye{0%,38%{opacity:0}52%,100%{opacity:1}}

/* local: 頭が動いても原点は開始位置のまま */
.fig .lo-head{animation:lo-head 5s ease-in-out infinite}
@keyframes lo-head{0%,100%{transform:translate(0,0)}30%{transform:translate(-12px,3px)}70%{transform:translate(11px,-2px)}}

/* bounded-floor: 境界の中を歩き、端に近づくと壁が見える */
.fig .bf-walk{animation:bf-walk 7s ease-in-out infinite}
.fig .bf-wall-l{opacity:0;animation:bf-wall-l 7s ease-in-out infinite}
.fig .bf-wall-r{opacity:0;animation:bf-wall-r 7s ease-in-out infinite}
@keyframes bf-walk{0%,100%{transform:translateX(0)}25%{transform:translateX(-46px)}75%{transform:translateX(46px)}}
@keyframes bf-wall-l{0%,12%,40%,100%{opacity:0}22%,30%{opacity:1}}
@keyframes bf-wall-r{0%,62%,90%,100%{opacity:0}72%,80%{opacity:1}}

/* unbounded: 原点から離れながら歩き続ける */
.fig .ub-dash{stroke-dasharray:14 10;animation:ub-dash 1.2s linear infinite}
.fig .ub-pass{animation:ub-pass 6s linear infinite}
.fig .ub-origin{transform:translateX(-120px);animation:ub-origin 6s linear infinite}
.fig .ub-trail{transform-origin:150px 168px;animation:ub-trail 6s linear infinite}
.fig .ub-bob{animation:ub-bob .6s ease-in-out infinite}
@keyframes ub-dash{to{stroke-dashoffset:24}}
@keyframes ub-pass{from{transform:translateX(0)}to{transform:translateX(-380px)}}
@keyframes ub-origin{0%{transform:translateX(0);opacity:1}80%{opacity:1}100%{transform:translateX(-120px);opacity:0}}
@keyframes ub-trail{0%{transform:scaleX(0)}100%{transform:scaleX(1)}}
@keyframes ub-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}

/* viewer: 頭と一緒に動くパネル */
.fig .vw-look{transform-origin:120px 100px;animation:vw-look 5s ease-in-out infinite}
@keyframes vw-look{0%,100%{transform:rotate(-15deg)}50%{transform:rotate(11deg)}}

/* controllers: 指して、引き金を引く */
.fig .ct-aim{transform-origin:78px 150px;animation:ct-aim 6s var(--ease) infinite}
.fig .ct-trigger{fill:var(--line-figure);animation:ct-trigger 6s linear infinite}
.fig .ct-target{animation:ct-target 6s var(--ease) infinite;transform-box:fill-box;transform-origin:50% 50%}
.fig .ct-check{animation:ct-check 6s var(--ease) infinite}
.fig .ct-ripple{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:ct-ripple 6s var(--ease) infinite}
@keyframes ct-aim{0%,14%{transform:rotate(22deg)}40%,90%{transform:rotate(0)}100%{transform:rotate(22deg)}}
@keyframes ct-trigger{0%,46%,62%,100%{fill:var(--line-figure)}50%,58%{fill:var(--brand)}}
@keyframes ct-target{0%,48%{fill:var(--surface);stroke:var(--ink);transform:scale(1)}54%{transform:scale(1.07)}60%,88%{fill:var(--brand-soft);stroke:var(--brand);transform:scale(1)}96%,100%{fill:var(--surface);stroke:var(--ink)}}
@keyframes ct-check{0%,50%{opacity:0}60%,88%{opacity:1}96%,100%{opacity:0}}
@keyframes ct-ripple{0%,48%{opacity:0;transform:scale(.4)}52%{opacity:.9}70%,100%{opacity:0;transform:scale(2.6)}}

/* hand-tracking: 関節を追い、つまむ、押す */
.fig .ht-hand{transform-origin:108px 172px;animation:ht-hand 6s ease-in-out infinite}
.fig .ht-joint{transform-box:fill-box;transform-origin:50% 50%;animation:ht-joint 2.4s ease-in-out infinite;animation-delay:calc(var(--i)*110ms)}
.fig .ht-index{animation:ht-index 3.6s var(--ease) infinite}
.fig .ht-thumb{animation:ht-thumb 3.6s var(--ease) infinite}
.fig .ht-ripple{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:ht-ripple 3.6s var(--ease) infinite}
.fig .ht-poke{animation:ht-poke 3.6s var(--ease) infinite}
.fig .ht-button{animation:ht-button 3.6s var(--ease) infinite}
@keyframes ht-hand{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(3deg)}}
@keyframes ht-joint{0%,60%,100%{transform:scale(1)}20%{transform:scale(1.6)}}
@keyframes ht-index{0%,20%,80%,100%{transform:translateY(-5px)}40%,60%{transform:translateY(2px)}}
@keyframes ht-thumb{0%,20%,80%,100%{transform:translateY(5px)}40%,60%{transform:translateY(-2px)}}
@keyframes ht-ripple{0%,38%{opacity:0;transform:scale(.4)}44%{opacity:.9}66%,100%{opacity:0;transform:scale(2.4)}}
@keyframes ht-poke{0%,20%,80%,100%{transform:translateX(-10px)}40%,60%{transform:translateX(12px)}}
@keyframes ht-button{0%,36%,66%,100%{fill:var(--surface);stroke:var(--ink);transform:translateX(0)}42%,60%{fill:var(--brand-soft);stroke:var(--brand);transform:translateX(3px)}}

/* plane-detection: 走査のあと、面が順に見つかる */
.fig .pd-plane{animation:pd-plane 7s var(--ease) infinite;animation-delay:calc(var(--i)*420ms)}
.fig .pd-scan{fill:var(--brand);opacity:0;animation:pd-scan 7s ease-in-out infinite}
@keyframes pd-plane{0%,14%{opacity:0}26%,88%{opacity:1}96%,100%{opacity:0}}
@keyframes pd-scan{0%{transform:translateX(0);opacity:0}6%{opacity:.8}34%{transform:translateX(242px);opacity:.8}40%,100%{transform:translateX(242px);opacity:0}}

/* mesh-detection: メッシュが張られ、ボールが当たって跳ねる */
.fig .md-mesh{stroke-dasharray:1;animation:md-mesh 7s ease-in-out infinite}
.fig .md-dot{animation:md-dot 7s ease-in-out infinite}
.fig .md-ball{animation:md-ball 7s ease-in infinite}
@keyframes md-mesh{0%,4%{stroke-dashoffset:1}44%,92%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes md-dot{0%,30%{opacity:0}46%,92%{opacity:1}100%{opacity:0}}
@keyframes md-ball{0%,48%{transform:translateY(-110px);opacity:0}52%{transform:translateY(-78px);opacity:1}62%{transform:translateY(0)}70%{transform:translateY(-30px)}78%{transform:translateY(0)}83%{transform:translateY(-10px)}88%,94%{transform:translateY(0);opacity:1}100%{transform:translateY(0);opacity:0}}

/* hit-test: レイが面に当たり、そこへ置く */
.fig .ht-ray{stroke-dasharray:.04 .03;animation:hit-ray 6s var(--ease) infinite}
.fig .hit-reticle{transform-box:fill-box;transform-origin:50% 50%;animation:hit-reticle 6s var(--ease) infinite}
.fig .hit-place{animation:hit-place 6s var(--ease) infinite}
@keyframes hit-ray{0%,6%{opacity:0}18%,88%{opacity:1}96%,100%{opacity:0}}
@keyframes hit-reticle{0%,20%{transform:scale(0);opacity:0}32%{transform:scale(1);opacity:1}42%{transform:scale(.86)}50%{transform:scale(1);opacity:1}58%,100%{transform:scale(1.3);opacity:0}}
@keyframes hit-place{0%,50%{transform:scale(0);opacity:0}62%,88%{transform:scale(1);opacity:1}96%,100%{transform:scale(0);opacity:0}}

/* anchors: 認識が補正されると、アンカーのない物だけがずれる */
.fig .an-drift{transform:translate(12px,5px);animation:an-drift 6s var(--ease) infinite}
@keyframes an-drift{0%,34%{transform:translate(0,0)}44%,88%{transform:translate(12px,5px)}98%,100%{transform:translate(0,0)}}

/* depth-sensing: 手前に描かれる場合と、後ろに隠れる場合 */
.fig .ds-ball{transform:translateX(30px);animation:ds-ball 5s ease-in-out infinite}
@keyframes ds-ball{0%,100%{transform:translateX(0)}50%{transform:translateX(78px)}}

/* light-estimation: 光が動くと、ハイライトと影が従う */
.fig .le-shadow{fill:var(--ink);opacity:.13;animation:le-shadow 6s ease-in-out infinite}
.fig .le-glint{fill:var(--surface);animation:le-glint 6s ease-in-out infinite}
.fig .le-light{animation:le-light 6s ease-in-out infinite}
@keyframes le-light{0%,100%{transform:translate(-86px,18px)}50%{transform:translate(86px,18px)}}
@keyframes le-glint{0%,100%{transform:translate(-14px,2px)}50%{transform:translate(14px,2px)}}
@keyframes le-shadow{0%,100%{transform:translateX(28px)}50%{transform:translateX(-28px)}}

/* dom-overlay: 3Dは動き、HTMLは画面に固定される */
.fig .do-scene{animation:do-scene 6s ease-in-out infinite}
.fig .do-button{transform-box:fill-box;transform-origin:50% 50%;animation:do-button 6s var(--ease) infinite}
.fig .do-tap{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:do-tap 6s var(--ease) infinite}
@keyframes do-scene{0%,100%{transform:translateX(-9px)}50%{transform:translateX(9px)}}
@keyframes do-button{0%,56%,72%,100%{transform:scale(1)}62%{transform:scale(.94)}}
@keyframes do-tap{0%,56%{opacity:0;transform:scale(.4)}60%{opacity:.9}78%,100%{opacity:0;transform:scale(2.4)}}

/* layers: 3Dの中の文字はぼやけ、レイヤーの文字はくっきり */
.fig .ly-blur .thick{stroke-width:5}
.fig .ly-front path{stroke-width:3.5}
.fig .ly-blur{filter:blur(1.6px);opacity:.6;animation:ly-blur .9s steps(2,end) infinite}
.fig .ly-front{transform-box:fill-box;transform-origin:50% 50%;animation:ly-front 5s var(--ease) infinite}
@keyframes ly-blur{0%{transform:translateY(-.5px);opacity:.5}100%{transform:translateY(.5px);opacity:.7}}
@keyframes ly-front{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}

/* postprocessing: 効果を重ねるたびに、1フレームの時間を使い切っていく */
.fig .pp-pass rect{fill:var(--brand-soft);stroke:var(--brand);stroke-width:2;animation:pp-pass 6s var(--ease) infinite;animation-delay:calc(var(--i)*900ms)}
.fig .pp-bar{transform-box:fill-box;transform-origin:0 50%;animation:pp-bar 6s var(--ease) infinite}
@keyframes pp-pass{0%,8%{fill:var(--surface);stroke:var(--line-figure)}18%,100%{fill:var(--brand-soft);stroke:var(--brand)}}
@keyframes pp-bar{0%,8%{transform:scaleX(.3)}18%,23%{transform:scaleX(.52)}33%,38%{transform:scaleX(.76)}48%,92%{transform:scaleX(1)}100%{transform:scaleX(.3)}}

/* antialias: 無効だと輪郭がちらつく */
.fig .aa-jag{animation:aa-jag .7s steps(2,end) infinite}
@keyframes aa-jag{0%{transform:translate(0,0)}100%{transform:translate(1.6px,-1.6px)}}

/* foveation: 中央だけ細かく描く */
.fig .fv-ring{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:fv-ring 4s var(--ease) infinite}
.fig .fv-center{animation:fv-center 4s ease-in-out infinite}
@keyframes fv-ring{0%{opacity:.9;transform:scale(.5)}70%,100%{opacity:0;transform:scale(3.2)}}
@keyframes fv-center{0%,100%{opacity:1}50%{opacity:.72}}

/* shadows: ライトが動くと影も動く */
.fig .sh-shadow{fill:var(--ink);opacity:.14;transform-origin:170px 150px;animation:sh-shadow 5s ease-in-out infinite}
.fig .sh-light{animation:sh-light 5s ease-in-out infinite}
.fig .sh-ray{animation:sh-ray 5s ease-in-out infinite}
@keyframes sh-shadow{0%,100%{transform:scaleX(.8)}50%{transform:scaleX(1.2)}}
@keyframes sh-light{0%,100%{transform:translateX(14px)}50%{transform:translateX(-14px)}}
@keyframes sh-ray{0%,100%{opacity:.35}50%{opacity:.9}}

/* 画面の外にある図と、動きを減らす設定では止める */
.figure-stage.is-paused .fig *{animation-play-state:paused}
@media (prefers-reduced-motion:reduce){.fig *{animation:none!important}}
`;
