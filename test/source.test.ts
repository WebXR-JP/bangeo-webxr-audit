import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveBudgets } from "../src/core/budgets.js";
import { allFindings } from "../src/core/report.js";
import type { CheckResult, Finding } from "../src/core/types.js";
import { detectFeatures } from "../src/features/detect.js";
import { fixSources } from "../src/fix/apply.js";
import { auditSources } from "../src/source/audit.js";

type Source = { path: string; text: string };

const budgets = resolveBudgets();

function audit(sources: Source[] | string) {
	const list = typeof sources === "string" ? [{ path: "main.js", text: sources }] : sources;
	const result = auditSources(list, budgets);
	const byId = new Map<string, CheckResult>(result.checks.map((check) => [check.rule.id, check]));
	const check = (id: string): CheckResult => {
		const found = byId.get(id);
		if (!found) throw new Error(`unknown rule ${id}`);
		return found;
	};
	return { ...result, check, findings: allFindings(result.checks), sources: list };
}

function severities(findings: Finding[]): string[] {
	return findings.map((finding) => `${finding.severity}:${finding.ruleId}`);
}

const HEADER = `
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
`;

const GOOD = `${HEADER}
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
const controller = renderer.xr.getController(0);
controller.addEventListener('selectstart', () => {});
scene.add(controller);
const grip = renderer.xr.getControllerGrip(0);
grip.add(new XRControllerModelFactory().createControllerModel(grip));
scene.add(grip);
renderer.setAnimationLoop(() => {
	renderer.render(scene, camera);
});
`;

const BROKEN = readFileSync(new URL("../examples/broken-vr/main.js", import.meta.url), "utf8");

describe("正しく書かれたコード", () => {
	it("エラーも警告も出さない", () => {
		const result = audit(GOOD);
		expect(severities(result.findings).filter((item) => !item.startsWith("info:"))).toEqual([]);
		expect(result.check("session/xr-not-enabled").status).toBe("pass");
		expect(result.check("session/raf-render-loop").status).toBe("pass");
	});

	it("使っているXR機能を読み取る", () => {
		const features = new Map(detectFeatures(audit(GOOD).project).map((usage) => [usage.id, usage]));
		expect(features.get("immersive-vr")?.state).toBe("active");
		expect(features.get("local-floor")?.state).toBe("active");
		expect(features.get("controllers")?.state).toBe("active");
		expect(features.get("antialias")?.state).toBe("active");
		expect(features.get("hand-tracking")?.state).toBe("unused");
		expect(features.get("bounded-floor")?.state).toBe("default");
	});
});

describe("問題を残したサンプル", () => {
	it("セッション、操作性、快適性、視認性、パフォーマンスの問題を検出する", () => {
		const found = severities(audit(BROKEN).findings);
		expect(found).toEqual(
			expect.arrayContaining([
				"error:session/xr-not-enabled",
				"error:session/raf-render-loop",
				"warning:input/controller-not-visible",
				"warning:input/hand-tracking-feature",
				"warning:comfort/camera-transform-in-xr",
				"error:comfort/forced-camera-rotation",
				"warning:comfort/forced-camera-rotation",
				"warning:comfort/near-plane",
				"warning:visibility/antialias",
				"warning:performance/raycast-entire-scene",
				"warning:performance/shadow-map-size",
			]),
		);
	});

	it("使っているのに要求していない機能を見分ける", () => {
		const features = new Map(
			detectFeatures(audit(BROKEN).project).map((usage) => [usage.id, usage]),
		);
		expect(features.get("hand-tracking")?.state).toBe("unrequested");
	});

	it("自動修正を当てると、直せる問題が消える", () => {
		const before = audit(BROKEN);
		const fixed = fixSources(before.sources, before.findings);
		expect(fixed.fixes.filter((fix) => fix.applied)).toHaveLength(3);
		const text = fixed.sources[0]?.text ?? "";
		expect(text).toContain("renderer.xr.enabled = true;");
		expect(text).toContain(
			"VRButton.createButton(renderer, { optionalFeatures: ['hand-tracking'] })",
		);
		expect(text).toContain("renderer.setAnimationLoop(animate);");
		expect(text).not.toContain("requestAnimationFrame(animate)");

		const after = audit(fixed.sources);
		expect(after.check("session/xr-not-enabled").status).toBe("pass");
		expect(after.check("session/raf-render-loop").status).toBe("pass");
		expect(after.check("input/hand-tracking-feature").status).toBe("pass");
		expect(after.findings.some((finding) => finding.fix)).toBe(false);
	});
});

describe("session/no-entry-point", () => {
	it("別の描画先に描くあいだだけXRを切って戻す書き方は、XRを有効にする指定として数えない", () => {
		const code = `
import * as THREE from 'three';
export function bakeShadow(gl, scene, camera, target) {
	const xr = gl.xr.enabled;
	gl.xr.enabled = false;
	const previous = gl.getRenderTarget();
	gl.setRenderTarget(target);
	gl.render(scene, camera);
	gl.setRenderTarget(previous);
	gl.xr.enabled = xr;
}
`;
		const result = audit(code);
		expect(result.project.usesXr).toBe(false);
		expect(result.check("session/no-entry-point").status).toBe("skipped");
		expect(result.findings).toEqual([]);
	});

	it("値を決めて有効にしている場合は、入り口がなければ指摘する", () => {
		const code = `
import * as THREE from 'three';
const renderer = new THREE.WebGLRenderer({ antialias: true });
const supported = 'xr' in navigator;
renderer.xr.enabled = supported;
renderer.setAnimationLoop(() => renderer.render(scene, camera));
`;
		expect(audit(code).check("session/no-entry-point").status).toBe("warning");
	});
});

describe("session/raf-render-loop", () => {
	it("クラスのメソッドで回しているループも修正できる", () => {
		const code = `${HEADER}
class App {
	constructor() {
		this.renderer = new THREE.WebGLRenderer({ antialias: true });
		this.renderer.xr.enabled = true;
		document.body.appendChild(VRButton.createButton(this.renderer));
		this.animate();
	}
	animate() {
		requestAnimationFrame(this.animate.bind(this));
		this.renderer.render(scene, camera);
	}
}
new App();
`;
		const before = audit(code);
		const finding = before.check("session/raf-render-loop").findings[0];
		expect(finding?.fix).toBeTruthy();
		const text = fixSources(before.sources, before.findings).sources[0]?.text ?? "";
		expect(text).toContain("this.renderer.setAnimationLoop(this.animate.bind(this));");
		expect(audit(text).check("session/raf-render-loop").status).toBe("pass");
	});

	it("条件付きで予約しているループは、検出するが自動修正しない", () => {
		const code = `${HEADER}
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
let running = true;
function animate() {
	if (running) requestAnimationFrame(animate);
	renderer.render(scene, camera);
}
animate();
`;
		const finding = audit(code).check("session/raf-render-loop").findings[0];
		expect(finding?.severity).toBe("error");
		expect(finding?.fix).toBeUndefined();
	});

	it("HTMLに直接書いたスクリプトでも、HTML上の行を指す", () => {
		const html = `<!doctype html>
<html>
<body>
<script type="module">
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
function animate() {
	requestAnimationFrame(animate);
	renderer.render(scene, camera);
}
animate();
</script>
</body>
</html>`;
		const result = audit([{ path: "index.html", text: html }]);
		const finding = result.check("session/raf-render-loop").findings[0];
		expect(finding?.location).toMatchObject({ file: "index.html", line: 11, column: 2 });
		const text = fixSources(result.sources, result.findings).sources[0]?.text ?? "";
		expect(text).toContain("renderer.setAnimationLoop(animate);\n</script>");
	});
});

describe("自分で requestSession を呼ぶコード", () => {
	const manual = (init: string, extra = "") => `${HEADER}
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
${extra}
button.addEventListener('click', async () => {
	if (!('xr' in navigator)) return;
	const session = await navigator.xr.requestSession('immersive-vr'${init});
	renderer.xr.setSession(session);
});
renderer.setAnimationLoop(() => renderer.render(scene, camera));
`;

	it("local-floor を要求していないと、セッションを開始できないことを指摘して直す", () => {
		const before = audit(manual(""));
		const finding = before.check("session/reference-space-feature").findings[0];
		expect(finding?.severity).toBe("error");
		const text = fixSources(before.sources, before.findings).sources[0]?.text ?? "";
		expect(text).toContain("requestSession('immersive-vr', { optionalFeatures: ['local-floor'] })");
		expect(audit(text).check("session/reference-space-feature").status).toBe("pass");
	});

	it("既存の optionalFeatures には追記する", () => {
		const before = audit(manual(", { optionalFeatures: ['hand-tracking'] }"));
		const text = fixSources(before.sources, before.findings).sources[0]?.text ?? "";
		expect(text).toContain("optionalFeatures: ['hand-tracking', 'local-floor']");
	});

	it("参照空間を local にしていれば指摘しない", () => {
		const result = audit(manual("", "renderer.xr.setReferenceSpaceType('local');"));
		expect(result.check("session/reference-space-feature").status).toBe("pass");
	});

	it("ページ読み込み時にそのまま呼ぶと、ユーザー操作がないことを指摘する", () => {
		const code = `${HEADER}
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] }).then((session) => {
	renderer.xr.setSession(session);
});
`;
		const result = audit(code);
		expect(result.check("session/request-without-user-activation").status).toBe("error");
		expect(result.check("compatibility/navigator-xr-unguarded").status).toBe("warning");
		expect(
			audit(manual(", { optionalFeatures: ['local-floor'] }")).check(
				"session/request-without-user-activation",
			).status,
		).toBe("pass");
	});
});

describe("快適性", () => {
	const rig = (body: string) => `${HEADER}
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);
${body}
`;

	it("イベントで一定角度ずつ回すスナップターンは指摘しない", () => {
		const code = rig(`
const controller = renderer.xr.getController(0);
controller.addEventListener('squeezestart', () => { rig.rotation.y -= Math.PI / 6; });
controller.add(new THREE.Line());
renderer.setAnimationLoop(() => renderer.render(scene, camera));`);
		expect(audit(code).check("comfort/forced-camera-rotation").status).toBe("pass");
	});

	it("毎フレーム少しずつ回すスムーズターンは警告、傾きはエラーにする", () => {
		const smooth = rig(`
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => { rig.rotation.y += clock.getDelta() * 0.8; renderer.render(scene, camera); });`);
		expect(audit(smooth).check("comfort/forced-camera-rotation").status).toBe("warning");
		const tilt = rig(`
rig.rotation.x = -0.3;
renderer.setAnimationLoop(() => renderer.render(scene, camera));`);
		expect(audit(tilt).check("comfort/forced-camera-rotation").status).toBe("error");
	});

	it("XRセッション中かどうかで分岐していれば、カメラ操作を指摘しない", () => {
		const loop = (guard: string) => `${HEADER}
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
renderer.setAnimationLoop((time) => {
	${guard} camera.position.x = Math.sin(time / 1000);
	renderer.render(scene, camera);
});`;
		expect(audit(loop("")).check("comfort/camera-transform-in-xr").status).toBe("warning");
		expect(
			audit(loop("if (!renderer.xr.isPresenting)")).check("comfort/camera-transform-in-xr").status,
		).toBe("pass");
	});
});

describe("ポストエフェクト", () => {
	it("EffectComposer と、不快感につながる効果を指摘する", () => {
		const code = `${HEADER}
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
const renderer = new THREE.WebGLRenderer();
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
const composer = new EffectComposer(renderer);
renderer.setAnimationLoop(() => composer.render());
`;
		const result = audit(code);
		const performance = result.check("performance/postprocessing-in-xr").findings[0];
		expect(performance?.data?.effects).toBe("UnrealBloomPass, BokehPass");
		expect(result.check("comfort/disorienting-post-effects").findings[0]?.data?.effect).toBe(
			"BokehPass",
		);
		const features = new Map(detectFeatures(result.project).map((usage) => [usage.id, usage]));
		expect(features.get("postprocessing")?.state).toBe("caution");
	});
});

describe("複数ファイルと無効化コメント", () => {
	it("別ファイルから取り込んだループ関数の中も調べる", () => {
		const result = audit([
			{
				path: "main.js",
				text: `${HEADER}
import { animate } from './loop.js';
export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
renderer.setAnimationLoop(animate);
`,
			},
			{
				path: "loop.js",
				text: `import * as THREE from 'three';
export function animate() {
	const geometry = new THREE.BoxGeometry(1, 1, 1);
	update(geometry);
}
function update() {}
`,
			},
		]);
		const finding = result.check("performance/allocation-in-loop").findings[0];
		expect(finding?.location).toMatchObject({ file: "loop.js", line: 3 });
	});

	it("コメントで1行だけ無効化できる", () => {
		const code = (comment: string) => `${HEADER}
${comment}
const renderer = new THREE.WebGLRenderer();
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));
renderer.setAnimationLoop(() => renderer.render(scene, camera));
`;
		expect(audit(code("")).check("visibility/antialias").status).toBe("warning");
		expect(
			audit(code("// webxr-audit-disable-next-line visibility/antialias")).check(
				"visibility/antialias",
			).status,
		).toBe("pass");
	});
});
