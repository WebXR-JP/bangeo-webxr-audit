import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveBudgets } from "../src/core/budgets.js";
import { l } from "../src/core/i18n.js";
import { allFindings } from "../src/core/report.js";
import type { Finding } from "../src/core/types.js";
import { fixSources } from "../src/fix/apply.js";
import { formatPitfallGuide } from "../src/reporters/pitfalls.js";
import { auditSources } from "../src/source/audit.js";
import { pitfalls } from "../src/source/pitfalls/index.js";
import { definePitfall } from "../src/source/pitfalls/pitfall.js";
import { ProjectModel } from "../src/source/project-model.js";
import { runSourceRules } from "../src/source/rule.js";

type Source = { path: string; text: string };

const budgets = resolveBudgets();
const DECODE = "pitfall/image-decode-wait";
const FRAME = "pitfall/page-animation-frame";

function audit(sources: Source[] | string, path = "example.jsx") {
	const list = typeof sources === "string" ? [{ path, text: sources }] : sources;
	const result = auditSources(list, budgets);
	const findings = allFindings(result.checks);
	const of = (id: string): Finding[] => findings.filter((finding) => finding.ruleId === id);
	return { ...result, findings, of, sources: list };
}

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const unix = (text: string) => text.replace(/\r\n/g, "\n");

describe("はまりどころの一覧", () => {
	it("名前が重ならず、例と確かめた日がそろっている", () => {
		const ids = pitfalls.map((pitfall) => pitfall.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const pitfall of pitfalls) {
			expect(pitfall.id).toBe(`pitfall/${pitfall.name}`);
			expect(pitfall.rule.meta.category).toBe("pitfall");
			expect(pitfall.examples.bad.length).toBeGreaterThan(0);
			expect(pitfall.examples.good.length).toBeGreaterThan(0);
			expect(pitfall.evidence.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			// 先頭の1組が、説明書きの「直す前」「直した後」になる
			expect(pitfall.info.recipe?.before).toBe(pitfall.examples.bad[0]?.code.trim());
			expect(pitfall.info.recipe?.after).toBe(pitfall.examples.good[0]?.code.trim());
		}
	});

	const bad = pitfalls.flatMap((pitfall) =>
		pitfall.examples.bad.map((example) => ({ pitfall, example, title: example.label.ja })),
	);
	const good = pitfalls.flatMap((pitfall) =>
		pitfall.examples.good.map((example) => ({ pitfall, example, title: example.label.ja })),
	);

	it.each(bad)("$pitfall.id は「$title」を指摘する", ({ pitfall, example }) => {
		const result = audit(example.code, example.path);
		expect(result.parseProblems).toEqual([]);
		expect(result.of(pitfall.id).length).toBeGreaterThan(0);
	});

	it.each(good)("$pitfall.id は「$title」を指摘しない", ({ pitfall, example }) => {
		const result = audit(example.code, example.path);
		expect(result.parseProblems).toEqual([]);
		expect(result.of(pitfall.id)).toEqual([]);
	});

	it.each(pitfalls)("$id の自動修正は、説明に書いたとおりにある（またはない）", (pitfall) => {
		for (const example of pitfall.examples.bad) {
			const before = audit(example.code, example.path);
			const found = before.of(pitfall.id);
			if (!pitfall.autofix) {
				expect(found.some((finding) => finding.fix)).toBe(false);
				continue;
			}
			expect(found.every((finding) => finding.fix)).toBe(true);
			// 直したコードは、もう指摘されない
			const fixed = fixSources(before.sources, found);
			expect(fixed.fixes.every((fix) => fix.applied)).toBe(true);
			const after = audit(fixed.sources);
			expect(after.parseProblems).toEqual([]);
			expect(after.of(pitfall.id)).toEqual([]);
		}
	});

	it("指摘には、どこで何が起きるかと、直し方が付く", () => {
		const [finding] = audit(pitfalls[0]?.examples.bad[0]?.code ?? "").of(DECODE);
		expect(finding?.severity).toBe("error");
		expect(finding?.message.ja).toContain("decode()");
		expect(finding?.hint?.ja).toContain("createImageBitmap()");
		expect(finding?.location).toMatchObject({ file: "example.jsx", line: 9 });
	});
});

describe("pitfall/image-decode-wait", () => {
	const reported = (code: string, path?: string) => audit(code, path).of(DECODE).length;

	it("待っている書き方を、形が違っても見つける", () => {
		expect(reported("export const ready = (image) => image.decode();")).toBe(1);
		expect(reported("image.decode().finally(() => show(image));")).toBe(1);
		expect(reported("const ready = image.decode();\nawait ready;\nshow(image);")).toBe(1);
		expect(
			reported("const waits = [];\nwaits.push(image.decode());\nawait Promise.all(waits);"),
		).toBe(1);
		expect(
			reported(
				"class Photo {\n\tload() { this.ready = this.image.decode(); }\n\tasync show() { await this.ready; }\n}",
			),
		).toBe(1);
		expect(
			reported(
				"export async function load(texture: { image: unknown }) {\n\tawait (texture.image as HTMLImageElement).decode();\n}",
				"example.ts",
			),
		).toBe(1);
	});

	it("待ち時間に上限がある書き方は指摘しない", () => {
		expect(reported("await withTimeout(image.decode(), 500);")).toBe(0);
		expect(reported("await Promise.any([image.decode(), sleep(500)]);")).toBe(0);
		expect(
			reported(
				"await new Promise((resolve) => {\n\timage.decode().then(resolve, resolve);\n\tsetTimeout(resolve, 300);\n});",
			),
		).toBe(0);
	});

	it("結果を待っていない書き方と、画像ではない decode() は指摘しない", () => {
		expect(reported("image.decode();\nshow(image);")).toBe(0);
		expect(reported("void image.decode();")).toBe(0);
		expect(reported("const bytes = await codec.decode(buffer);")).toBe(0);
		expect(reported("const text = await utf8Decoder.decode();")).toBe(0);
		expect(reported("const frame = await new ImageDecoder(init).decode();")).toBe(0);
		expect(reported("class Parser {\n\tasync run() { return await this.decode(); }\n}")).toBe(0);
	});

	it("XRセッション中かどうかを見て分けているコードは指摘しない", () => {
		expect(reported("if (!renderer.xr.isPresenting) await image.decode();")).toBe(0);
		expect(
			reported(
				"async function prepare(image) {\n\tif (renderer.xr.isPresenting) return;\n\tawait image.decode();\n}",
			),
		).toBe(0);
	});

	it("自動修正は、待ちをタイマーとの競争に書き換える", () => {
		const code = `import { TextureLoader } from "three";
new TextureLoader().load(url, (texture) => {
	const image = texture.image;
	void (image.decode?.() ?? Promise.resolve())
		.catch(() => {})
		.then(() => show(texture));
});
`;
		const before = audit(code, "shelf.ts");
		const [finding] = before.of(DECODE);
		expect(finding?.fix?.description.ja).toBe("decode() の待ちに上限（0.5秒）を付ける");
		const fixed = fixSources(before.sources, before.findings);
		expect(fixed.sources[0]?.text).toContain(
			"void (Promise.race([image.decode?.(), new Promise((resolve) => setTimeout(resolve, 500))]) ?? Promise.resolve())",
		);
		expect(audit(fixed.sources).of(DECODE)).toEqual([]);
	});

	it("無効化のコメントで、その行の指摘を消せる", () => {
		const code =
			"// VRに入る前にだけ呼ぶ\n// webxr-audit-disable-next-line pitfall/image-decode-wait\nawait image.decode();";
		expect(reported(code)).toBe(0);
	});

	it("戻り値を使わない呼び出し先に渡した関数は、待っているとみなさない", () => {
		expect(reported("images.forEach((image) => image.decode());")).toBe(0);
		expect(reported("button.addEventListener('click', () => image.decode());")).toBe(0);
		// map の結果は、あとでまとめて待つ
		expect(reported("const waits = images.map((image) => image.decode());")).toBe(1);
	});

	it("名前から画像ではないと分かる相手は指摘しない", () => {
		expect(reported("const pcm = await audioPlayer.decode();")).toBe(0);
		expect(reported("const tree = await this.parser.decode();")).toBe(0);
		expect(reported("await poster.decode();")).toBe(1);
	});

	it("セッションの状態を見ていても、抜けていなければ指摘する", () => {
		const code = `async function prepare(image) {
	if (renderer.xr.isPresenting) hud.hide();
	await image.decode();
}`;
		expect(reported(code)).toBe(1);
	});
});

describe("pitfall/page-animation-frame", () => {
	const BROKEN_VR = read("../examples/broken-vr/main.js");

	it("XRを扱うプロジェクトの描画ループは、session/raf-render-loop に任せる", () => {
		const result = audit(BROKEN_VR, "main.js");
		expect(result.project.usesXr).toBe(true);
		expect(result.of("session/raf-render-loop")).toHaveLength(1);
		expect(result.of(FRAME)).toEqual([]);
	});

	it("セッションを開始するコードがないプロジェクトでは、描画ループも指摘する", () => {
		const code = `import * as THREE from "three";
const renderer = new THREE.WebGLRenderer();
function animate() {
	requestAnimationFrame(animate);
	renderer.render(scene, camera);
}
animate();
`;
		const result = audit(code, "main.js");
		expect(result.project.usesXr).toBe(false);
		expect(result.of(FRAME)).toHaveLength(1);
		expect(result.of(FRAME)[0]?.hint?.ja).toContain("renderer.setAnimationLoop()");
	});

	it("間に関数を挟んだループも見つける", () => {
		const code = `import * as THREE from "three";
const mixer = new THREE.AnimationMixer(model);
function tick() {
	mixer.update(1 / 60);
	requestAnimationFrame(() => tick());
}
tick();
`;
		expect(audit(code, "main.js").of(FRAME)).toHaveLength(1);
	});

	it("React Three Fiberのファイルでは、useFrame への移し方を示す", () => {
		const [finding] = audit(pitfalls[1]?.examples.bad[0]?.code ?? "").of(FRAME);
		expect(finding?.hint?.ja).toContain("useFrame()");
		expect(finding?.severity).toBe("warning");
	});

	it("XRSession のフレームで回すループと、3Dに関わらないファイルのループは指摘しない", () => {
		const xrLoop = `import * as THREE from "three";
function onXRFrame(time, frame) {
	update(frame);
	session.requestAnimationFrame(onXRFrame);
}
session.requestAnimationFrame(onXRFrame);
`;
		expect(audit(xrLoop, "main.js").of(FRAME)).toEqual([]);

		const domOnly = `const bar = document.querySelector(".progress");
function follow() {
	bar.style.width = \`\${window.scrollY}px\`;
	requestAnimationFrame(follow);
}
follow();
`;
		expect(
			audit([
				{
					path: "scene.js",
					text: 'import * as THREE from "three";\nexport const scene = new THREE.Scene();',
				},
				{ path: "ui/progress.js", text: domOnly },
			]).of(FRAME),
		).toEqual([]);
	});

	it("フレームを待つPromiseを見つけ、上限のある待ちは指摘しない", () => {
		const reported = (code: string) => audit(code, "main.js").of(FRAME).length;
		expect(reported("await new Promise(requestAnimationFrame);")).toBe(1);
		expect(
			reported(
				"const nextFrame = () => new Promise((done) => window.requestAnimationFrame(done));",
			),
		).toBe(1);
		expect(
			reported(
				"await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));",
			),
		).toBe(1);
		expect(
			reported(
				"await Promise.race([new Promise(requestAnimationFrame), new Promise((r) => setTimeout(r, 50))]);",
			),
		).toBe(0);
		// XRセッションのフレームを待つのは問題ない
		expect(
			reported("await new Promise((resolve) => session.requestAnimationFrame(resolve));"),
		).toBe(0);
	});
});

describe("セッションを開始するコードがないプロジェクト", () => {
	const WORLD = read("../examples/broken-world/World.jsx");

	it("ワールドのサンプルから、はまりどころを見つける", () => {
		const result = audit(WORLD, "World.jsx");
		expect(result.project.usesXr).toBe(false);
		expect(result.findings.map((finding) => `${finding.severity}:${finding.ruleId}`)).toEqual([
			`error:${DECODE}`,
			`warning:${FRAME}`,
			`warning:${FRAME}`,
		]);
		expect(result.of(FRAME).map((finding) => finding.location?.line)).toEqual([22, 65]);
	});

	it("自動修正のあとは、decode() の指摘が消える", () => {
		const before = audit(WORLD, "World.jsx");
		const fixed = fixSources(before.sources, before.findings);
		expect(fixed.fixes.filter((fix) => fix.applied)).toHaveLength(1);
		expect(fixed.sources[0]?.text).toContain(
			"await Promise.race([texture.image.decode(), new Promise((resolve) => setTimeout(resolve, 500))]);",
		);
		expect(audit(fixed.sources).of(DECODE)).toEqual([]);
	});
});

describe("はまりどころの足し方", () => {
	it("「何を使っているか」だけの定義で、検査を足せる", () => {
		const sample = definePitfall({
			name: "sample-use",
			severity: "warning",
			title: l("例", "Example"),
			symptom: l("例の症状。", "Example symptom."),
			cause: l("例の原因。", "Example cause."),
			message: l("ここで使っています。", "Used here."),
			fix: l("別の方法にします。", "Use something else."),
			evidence: { level: "docs", date: "2026-01-01", where: l("例", "Example") },
			examples: { bad: [], good: [] },
			uses: { call: ["requestIdleCallback"], method: ["getVRDisplays"], import: /^gsap($|\/)/ },
		});
		const project = ProjectModel.fromSources([
			{
				path: "main.js",
				text: `import gsap from "gsap";
window.requestIdleCallback(() => warm());
navigator.getVRDisplays();
import { requestIdleCallback as later } from "./polyfill.js";
`,
			},
		]);
		const [check] = runSourceRules(project, [sample.rule], budgets);
		expect(check?.rule.id).toBe("pitfall/sample-use");
		expect(check?.findings.map((finding) => finding.location?.line)).toEqual([1, 2, 3]);
		expect(check?.findings[0]?.message.ja).toBe("ここで使っています。");
		expect(check?.findings[0]?.hint?.ja).toBe("別の方法にします。");
		expect(check?.rule.description.ja).toBe("例の症状。例の原因。");
	});

	it("名前の付け方と、見つけ方の書き忘れを、定義の時点で知らせる", () => {
		const base = {
			severity: "warning" as const,
			title: l("例", "Example"),
			symptom: l("例", "Example"),
			cause: l("例", "Example"),
			message: l("例", "Example"),
			fix: l("例", "Example"),
			evidence: { level: "docs" as const, date: "2026-01-01", where: l("例", "Example") },
			examples: { bad: [], good: [] },
		};
		expect(() => definePitfall({ ...base, name: "Bad Name", uses: { call: ["x"] } })).toThrow(
			/lower-case/,
		);
		expect(() => definePitfall({ ...base, name: "no-finder" })).toThrow(/"uses" or "find"/);
	});
});

describe("説明書き", () => {
	it("スキルに入れる一覧は、定義から作ったものと一致する", () => {
		// 一致しないときは `pnpm run docs` で作り直す
		expect(unix(read("../skills/bangeo-webxr-audit/pitfalls.md"))).toBe(formatPitfallGuide("ja"));
	});

	it("検査項目の文書とスキルが、すべてのはまりどころに触れている", () => {
		const checks = read("../docs/checks.md");
		const skill = read("../skills/bangeo-webxr-audit/SKILL.md");
		for (const pitfall of pitfalls) expect(checks).toContain(pitfall.id);
		expect(skill).toContain("pitfalls.md");
		expect(skill).toContain("pitfall/");
	});

	it("英語でも書き出せる", () => {
		const guide = formatPitfallGuide("en");
		expect(guide).toContain("# Pitfalls inside an XR session");
		expect(guide).toContain("confirmed on a device (2026-11-25)");
		expect(guide).toContain("| [`pitfall/image-decode-wait`](#pitfallimage-decode-wait) | Error |");
	});
});
