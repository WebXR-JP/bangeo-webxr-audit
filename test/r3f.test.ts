import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveBudgets } from "../src/core/budgets.js";
import { allFindings } from "../src/core/report.js";
import type { CheckResult, Finding } from "../src/core/types.js";
import { detectFeatures } from "../src/features/detect.js";
import { auditSources } from "../src/source/audit.js";
import type { ProjectEnvironment } from "../src/source/project-model.js";

type Source = { path: string; text: string };

const budgets = resolveBudgets();
const V6: ProjectEnvironment = { fiberVersion: "9.5.0", reactXrVersion: "6.6.29" };
const V5: ProjectEnvironment = { fiberVersion: "8.18.0", reactXrVersion: "5.7.1" };

function audit(sources: Source[] | string, environment: ProjectEnvironment = V6) {
	const list = typeof sources === "string" ? [{ path: "App.jsx", text: sources }] : sources;
	const result = auditSources(list, budgets, environment);
	const byId = new Map<string, CheckResult>(result.checks.map((check) => [check.rule.id, check]));
	const check = (id: string): CheckResult => {
		const found = byId.get(id);
		if (!found) throw new Error(`unknown rule ${id}`);
		return found;
	};
	const features = new Map(detectFeatures(result.project).map((usage) => [usage.id, usage]));
	return { ...result, check, features, findings: allFindings(result.checks) };
}

function severities(findings: Finding[]): string[] {
	return findings.map((finding) => `${finding.severity}:${finding.ruleId}`);
}

/** 問題のない @react-three/xr v6 のアプリ。 */
const app = (options: { store?: string; scene?: string; canvas?: string; extra?: string } = {}) => `
import { Canvas, useFrame } from '@react-three/fiber';
import { XR, createXRStore } from '@react-three/xr';
${options.extra ?? ""}
const store = createXRStore(${options.store ?? ""});
export function App() {
	return (
		<>
			<button onClick={() => store.enterVR()}>VRで見る</button>
			<Canvas ${options.canvas ?? ""}>
				<XR store={store}>
					<mesh onClick={() => console.log('hit')} position={[0, 1.4, -1]}>
						<boxGeometry />
					</mesh>
					${options.scene ?? ""}
				</XR>
			</Canvas>
		</>
	);
}
`;

const BROKEN = readFileSync(new URL("../examples/broken-r3f/App.jsx", import.meta.url), "utf8");

describe("React Three Fiber: 正しく書かれたコード", () => {
	it("エラーも警告も出さず、R3F向けの名前で結果を返す", () => {
		const result = audit(app());
		expect(severities(result.findings)).toEqual([]);
		const connected = result.check("session/xr-not-enabled");
		expect(connected.status).toBe("pass");
		expect(connected.rule.title.ja).toBe("<XR> でXRセッションをCanvasにつないでいる");
		expect(result.check("session/raf-render-loop").status).toBe("pass");
		expect(result.check("session/no-entry-point").status).toBe("pass");
		expect(result.check("visibility/antialias").status).toBe("pass");
		expect(result.check("compatibility/react-xr-version").status).toBe("pass");
	});

	it("three を直接取り込んでいなくても、Three.jsのプロジェクトとして検査する", () => {
		const result = audit(app());
		expect(result.project.usesThree).toBe(true);
		expect(result.checks.length).toBeGreaterThan(0);
	});

	it("ライブラリが既定で用意する機能を読み取る", () => {
		const { features } = audit(app());
		expect(features.get("immersive-vr")?.state).toBe("active");
		expect(features.get("local-floor")?.state).toBe("active");
		expect(features.get("controllers")?.state).toBe("active");
		// v6は hand-tracking を既定で要求し、手のモデルも表示する
		expect(features.get("hand-tracking")).toMatchObject({ state: "default", used: true });
		expect(features.get("antialias")?.state).toBe("active");
		// 既定で要求されるだけで、コードで使っていない機能は「未使用」にはしないが、利用中にも数えない
		expect(features.get("plane-detection")).toMatchObject({ state: "default", used: false });
	});

	it("createXRStore のオプションから、要求する機能を読み取る", () => {
		const { features } = audit(
			app({
				store: "{ handTracking: false, depthSensing: true, bounded: true, hitTest: 'required' }",
			}),
		);
		expect(features.get("hand-tracking")?.state).toBe("unused");
		expect(features.get("depth-sensing")?.state).toBe("optional");
		expect(features.get("bounded-floor")?.state).toBe("required");
		expect(features.get("hit-test")?.state).toBe("required");
	});
});

describe("React Three Fiber: 問題を残したサンプル", () => {
	it("セッション、操作性、快適性、視認性、パフォーマンスの問題を検出する", () => {
		const found = severities(audit(BROKEN).findings);
		expect(found).toEqual(
			expect.arrayContaining([
				"error:session/xr-not-enabled",
				"error:session/request-without-user-activation",
				"warning:input/controller-not-visible",
				"warning:comfort/camera-transform-in-xr",
				"error:comfort/forced-camera-rotation",
				"warning:comfort/forced-camera-rotation",
				"info:comfort/smooth-locomotion",
				"warning:comfort/disorienting-post-effects",
				"warning:visibility/dom-labels-in-vr",
				"warning:visibility/framebuffer-scale",
				"warning:performance/allocation-in-loop",
				"warning:performance/postprocessing-in-xr",
				"warning:performance/shadow-map-size",
				"info:performance/foveation-disabled",
				"warning:performance/transmission-material",
			]),
		);
		expect(found.filter((item) => item.startsWith("error:"))).toHaveLength(3);
	});
});

describe("React Three Fiber: セッション", () => {
	it("<XR> がなければ、XRを開始できないことを指摘する", () => {
		const code = `
import { Canvas } from '@react-three/fiber';
import { createXRStore } from '@react-three/xr';
const store = createXRStore();
export const App = () => (
	<>
		<button onClick={() => store.enterVR()}>VR</button>
		<Canvas><mesh /></Canvas>
	</>
);`;
		const finding = audit(code).check("session/xr-not-enabled").findings[0];
		expect(finding?.severity).toBe("error");
		expect(finding?.message.ja).toContain("not connected to three.js");
		expect(finding?.location).toMatchObject({ file: "App.jsx", line: 7 });
	});

	it("ストアと <XR> が別のファイルにあっても、つながっていると判断する", () => {
		const result = audit([
			{
				path: "xrStore.ts",
				text: "import { createXRStore } from '@react-three/xr';\nexport const xrStore = createXRStore({ hand: false });\n",
			},
			{
				path: "Scene.tsx",
				text: `import { XR } from '@react-three/xr';
import { xrStore } from './xrStore';
export function Scene() {
	return <XR store={xrStore}><mesh onClick={() => {}} /></XR>;
}`,
			},
			{
				path: "App.tsx",
				text: `import { Canvas } from '@react-three/fiber';
import { useCallback } from 'react';
import { Scene } from './Scene';
import { xrStore } from './xrStore';
export function App() {
	const enter = useCallback(async () => { await xrStore.enterVR(); }, []);
	return <><button onClick={enter}>VR</button><Canvas><Scene /></Canvas></>;
}`,
			},
		]);
		expect(result.check("session/xr-not-enabled").status).toBe("pass");
		expect(result.check("session/request-without-user-activation").status).toBe("pass");
		expect(result.check("session/no-entry-point").status).toBe("pass");
	});

	it("v6の <XR> に store がなければ指摘し、v5の <XR> は指摘しない", () => {
		const code = `
import { Canvas } from '@react-three/fiber';
import { XR, VRButton } from '@react-three/xr';
export const App = () => (
	<>
		<VRButton />
		<Canvas><XR><mesh /></XR></Canvas>
	</>
);`;
		expect(audit(code, V6).check("session/xr-not-enabled").status).toBe("error");
		expect(audit(code, V5).check("session/xr-not-enabled").status).toBe("pass");
	});

	it("useEffect の中で enterVR() を呼ぶと、ユーザー操作がないことを指摘する", () => {
		const code = app({
			extra:
				"import { useEffect } from 'react';\nexport function Auto() { useEffect(() => { store.enterVR(); }, []); return null; }",
		});
		const check = audit(code).check("session/request-without-user-activation");
		expect(check.status).toBe("error");
		expect(check.findings).toHaveLength(1);
		expect(check.findings[0]?.message.ja).toContain("store.enterVR()");
	});

	it("<XR> はあるのに入り口がなければ警告する", () => {
		const code = `
import { Canvas } from '@react-three/fiber';
import { XR, createXRStore } from '@react-three/xr';
const store = createXRStore();
export const App = () => <Canvas><XR store={store}><mesh /></XR></Canvas>;`;
		expect(audit(code).check("session/no-entry-point").status).toBe("warning");
	});

	it('frameloop="never" のCanvasは、XRのフレームを描画しないことを指摘する', () => {
		const check = audit(app({ canvas: 'frameloop="never"' })).check("session/raf-render-loop");
		expect(check.status).toBe("error");
		expect(
			audit(app({ canvas: 'frameloop="demand"' })).check("session/raf-render-loop").status,
		).toBe("pass");
	});

	it("R3FのCanvasに素のVRButtonをつないだ構成では、xr.enabled を求めない", () => {
		const code = `
import { Canvas } from '@react-three/fiber';
import { VRButton } from 'three/addons/webxr/VRButton.js';
export const App = () => (
	<Canvas onCreated={({ gl }) => document.body.appendChild(VRButton.createButton(gl))}>
		<mesh />
	</Canvas>
);`;
		expect(audit(code, {}).check("session/xr-not-enabled").status).toBe("pass");
	});

	it("customSessionInit に local-floor がなければ、セッションを開始できないことを指摘する", () => {
		const broken = app({ store: "{ customSessionInit: { optionalFeatures: ['hand-tracking'] } }" });
		expect(audit(broken).check("session/reference-space-feature").status).toBe("error");
		const fine = app({ store: "{ customSessionInit: { requiredFeatures: ['local-floor'] } }" });
		expect(audit(fine).check("session/reference-space-feature").status).toBe("pass");
	});
});

describe("React Three Fiber: バージョンと書き方の食い違い", () => {
	it("v5が入っているのにv6のAPIを使っていると、エラーにする", () => {
		const finding = audit(app(), V5).check("compatibility/react-xr-version").findings[0];
		expect(finding?.severity).toBe("error");
		expect(finding?.message.ja).toContain("@react-three/xr 5.7.1 には createXRStore がありません");
	});

	it("v6が入っているのにv5のAPIを使っていると、エラーにする", () => {
		const code = `
import { Canvas } from '@react-three/fiber';
import { XR, VRButton, Controllers, Hands } from '@react-three/xr';
export const App = () => <><VRButton /><Canvas><XR><Controllers /><Hands /></XR></Canvas></>;`;
		const finding = audit(code, V6).check("compatibility/react-xr-version").findings[0];
		expect(finding?.data?.names).toBe("Controllers, Hands");
		expect(audit(code, V5).check("compatibility/react-xr-version").status).toBe("pass");
	});

	it("バージョンが分からなければ判定しない", () => {
		expect(
			audit(app(), { reactXrVersion: "workspace:*" }).check("compatibility/react-xr-version")
				.status,
		).toBe("skipped");
	});
});

describe("React Three Fiber: 操作性", () => {
	it("マウスとキーボードだけに頼る構成を指摘し、ポインターイベントがあれば指摘しない", () => {
		const desktopOnly = `
import { Canvas } from '@react-three/fiber';
import { PointerLockControls } from '@react-three/drei';
import { XR, createXRStore } from '@react-three/xr';
const store = createXRStore();
export const App = () => (
	<>
		<button onClick={() => store.enterVR()}>VR</button>
		<Canvas><XR store={store}><PointerLockControls /><mesh /></XR></Canvas>
	</>
);`;
		expect(audit(desktopOnly).check("input/desktop-only-input").status).toBe("warning");
		const withPointer = app({
			extra: "import { PointerLockControls } from '@react-three/drei';",
			scene: "<PointerLockControls />",
		});
		expect(audit(withPointer).check("input/desktop-only-input").status).toBe("pass");
	});

	it("controller: false で表示を消し、かわりに描くコードもなければ警告する", () => {
		expect(
			audit(app({ store: "{ controller: false }" })).check("input/controller-not-visible").status,
		).toBe("warning");
		const custom = app({
			store: "{ controller: false, hand: false }",
			extra: "import { useXRInputSourceState, XRSpace } from '@react-three/xr';",
		});
		expect(audit(custom).check("input/controller-not-visible").status).toBe("pass");
	});

	it("手のAPIを使いながら handTracking: false にしていると警告する", () => {
		const code = app({
			store: "{ handTracking: false }",
			extra: "import { XRHandModel } from '@react-three/xr';",
		});
		expect(audit(code).check("input/hand-tracking-feature").status).toBe("warning");
		const fine = app({ extra: "import { XRHandModel } from '@react-three/xr';" });
		expect(audit(fine).check("input/hand-tracking-feature").status).toBe("pass");
	});
});

describe("React Three Fiber: v5の書き方", () => {
	const v5 = (button: string, scene = "<Controllers /><Hands />") => `
import { Canvas } from '@react-three/fiber';
import { XR, VRButton, XRButton, Controllers, Hands } from '@react-three/xr';
export const App = () => (
	<>
		${button}
		<Canvas><XR foveation={1}>${scene}<mesh /></XR></Canvas>
	</>
);`;

	it("sessionInit を渡して hand-tracking が外れた <VRButton> を指摘する", () => {
		expect(audit(v5("<VRButton />"), V5).check("input/hand-tracking-feature").status).toBe("pass");
		const custom = v5("<VRButton sessionInit={{ optionalFeatures: ['local-floor'] }} />");
		const finding = audit(custom, V5).check("input/hand-tracking-feature").findings[0];
		expect(finding?.message.ja).toContain("sessionInit を渡すと既定の機能リストは置き換わる");
		expect(
			audit(v5('<XRButton mode="VR" />'), V5).check("input/hand-tracking-feature").status,
		).toBe("warning");
	});

	it("<Controllers /> がなければ、コントローラーが見えないことを警告する", () => {
		expect(
			audit(v5("<VRButton />", "<Hands />"), V5).check("input/controller-not-visible").status,
		).toBe("warning");
		expect(audit(v5("<VRButton />"), V5).check("input/controller-not-visible").status).toBe("pass");
	});

	it("foveation を指定しない <XR> は、既定で無効になることを知らせる", () => {
		const code = v5("<VRButton />").replace(" foveation={1}", "");
		const finding = audit(code, V5).check("performance/foveation-disabled").findings[0];
		expect(finding?.severity).toBe("info");
		expect(audit(v5("<VRButton />"), V5).check("performance/foveation-disabled").status).toBe(
			"pass",
		);
	});

	it("Canvasのカメラの near は、v5では検査し、v6では対象外にする", () => {
		const v5Code = v5("<VRButton />").replace("<Canvas>", "<Canvas camera={{ near: 1 }}>");
		expect(audit(v5Code, V5).check("comfort/near-plane").status).toBe("warning");
		expect(audit(app({ canvas: "camera={{ near: 1 }}" })).check("comfort/near-plane").status).toBe(
			"skipped",
		);
	});
});

describe("React Three Fiber: 快適性", () => {
	const mover = (body: string, component = "") => `
import { useFrame } from '@react-three/fiber';
${component}
export function Mover() {
	useFrame((state) => {
		${body}
	});
	return null;
}`;
	const withMover = (body: string, component = "") =>
		audit([
			{
				path: "App.jsx",
				text: app({ extra: "import { Mover } from './Mover';", scene: "<Mover />" }),
			},
			{ path: "Mover.jsx", text: mover(body, component) },
		]).check("comfort/camera-transform-in-xr").status;

	it("useFrame の中でカメラを動かすと警告し、XRセッション中に止めていれば警告しない", () => {
		expect(withMover("state.camera.position.x = Math.sin(state.clock.elapsedTime);")).toBe(
			"warning",
		);
		expect(
			withMover(
				"if (state.gl.xr.isPresenting) return; state.camera.position.x = 1 + state.clock.elapsedTime;",
			),
		).toBe("pass");
	});

	it("isInVR のようなフラグで止めている場合も警告しない", () => {
		const code = `
import { useFrame } from '@react-three/fiber';
export const useCameraSync = ({ isInVR }) => {
	useFrame(({ camera }) => {
		if (isInVR) return;
		camera.position.set(0, 2, 0);
	});
};`;
		const result = audit([
			{ path: "App.jsx", text: app() },
			{ path: "useCameraSync.js", text: code },
		]);
		expect(result.check("comfort/camera-transform-in-xr").status).toBe("pass");
	});

	it("親がXRセッションの状態で出し分けているコンポーネントは、警告しない", () => {
		const player = `
import { useXR } from '@react-three/xr';
import { DesktopPlayer } from './DesktopPlayer';
export function Player() {
	const isPresenting = useXR((state) => state.session) !== undefined;
	return isPresenting ? null : <DesktopPlayer />;
}`;
		const desktop = `
import { useFrame } from '@react-three/fiber';
export function DesktopPlayer() {
	useFrame(({ camera }) => { camera.rotation.y += 0.01; });
	return null;
}`;
		const sources = (playerCode: string) => [
			{
				path: "App.jsx",
				text: app({ extra: "import { Player } from './Player';", scene: "<Player />" }),
			},
			{ path: "Player.jsx", text: playerCode },
			{ path: "DesktopPlayer.jsx", text: desktop },
		];
		expect(audit(sources(player)).check("comfort/camera-transform-in-xr").status).toBe("pass");
		const unguarded =
			"import { DesktopPlayer } from './DesktopPlayer';\nexport const Player = () => <DesktopPlayer />;";
		expect(audit(sources(unguarded)).check("comfort/camera-transform-in-xr").status).toBe(
			"warning",
		);
	});

	it("<XROrigin> を毎フレーム回すスムーズターンを警告する", () => {
		const code = app({
			extra: `import { XROrigin } from '@react-three/xr';
import { useRef } from 'react';
function Rig() {
	const origin = useRef(null);
	useFrame((state, delta) => {
		const rig = origin.current;
		rig.rotation.y += delta * 0.5;
	});
	return <XROrigin ref={origin} />;
}`,
			scene: "<Rig />",
		});
		const finding = audit(code).check("comfort/forced-camera-rotation").findings[0];
		expect(finding).toMatchObject({ severity: "warning", data: { kind: "smooth-yaw" } });
	});

	it("Canvasのカメラ位置がXRで使われないことを知らせ、<XROrigin> があれば知らせない", () => {
		const canvas = "camera={{ position: [0, 2, 8] }}";
		const finding = audit(app({ canvas })).check("comfort/camera-start-pose").findings[0];
		expect(finding?.severity).toBe("info");
		expect(finding?.hint?.ja).toContain("<XROrigin position={[0, 0, 8]} />");
		const placed = app({
			canvas,
			extra: "import { XROrigin } from '@react-three/xr';",
			scene: "<XROrigin position={[0, 0, 8]} />",
		});
		expect(audit(placed).check("comfort/camera-start-pose").status).toBe("pass");
	});
});

describe("React Three Fiber: 視認性とパフォーマンス", () => {
	it("gl で antialias を切ったCanvasを警告する", () => {
		expect(
			audit(app({ canvas: "gl={{ antialias: false }}" })).check("visibility/antialias").status,
		).toBe("warning");
	});

	it("drei の <Html> を警告し、XRセッション中に出さない書き方なら警告しない", () => {
		const extra =
			"import { Html } from '@react-three/drei';\nimport { IfInSessionMode } from '@react-three/xr';";
		const plain = app({ extra, scene: "<Html><p>label</p></Html>" });
		expect(audit(plain).check("visibility/dom-labels-in-vr").status).toBe("warning");
		const guarded = app({
			extra,
			scene:
				'<IfInSessionMode deny={["immersive-vr", "immersive-ar"]}><Html><p>label</p></Html></IfInSessionMode>',
		});
		expect(audit(guarded).check("visibility/dom-labels-in-vr").status).toBe("pass");
	});

	it("<EffectComposer> を指摘し、セッションがないときだけ描画していれば指摘しない", () => {
		const effects = (scene: string) => `
import { EffectComposer, Bloom, Glitch } from '@react-three/postprocessing';
import { useXR } from '@react-three/xr';
export function Effects() {
	const session = useXR((state) => state.session);
	return ${scene};
}`;
		const sources = (scene: string) => [
			{
				path: "App.jsx",
				text: app({ extra: "import { Effects } from './Effects';", scene: "<Effects />" }),
			},
			{ path: "Effects.jsx", text: effects(scene) },
		];
		const composer = "<EffectComposer><Bloom /><Glitch /></EffectComposer>";
		// 同じコンポーネントで session を読んでいるので、ここでは出し分けていると判断される
		expect(
			audit(sources(`session ? null : ${composer}`)).check("performance/postprocessing-in-xr")
				.status,
		).toBe("pass");

		const always = app({
			extra: "import { EffectComposer, Bloom, Glitch } from '@react-three/postprocessing';",
			scene: composer,
		});
		const result = audit(always);
		expect(result.check("performance/postprocessing-in-xr").findings[0]?.data?.effects).toBe(
			"Bloom, Glitch",
		);
		expect(result.check("comfort/disorienting-post-effects").findings[0]?.data?.effect).toBe(
			"Glitch",
		);
		expect(result.features.get("postprocessing")?.state).toBe("caution");
	});

	it("JSXの中のコメントでも、1行だけ無効化できる", () => {
		const extra = "import { Html } from '@react-three/drei';";
		const scene = (comment: string) => `{/* ${comment} */}\n<Html><p>label</p></Html>`;
		expect(
			audit(app({ extra, scene: scene("説明用のラベル") })).check("visibility/dom-labels-in-vr")
				.status,
		).toBe("warning");
		expect(
			audit(
				app({ extra, scene: scene("webxr-audit-disable-next-line visibility/dom-labels-in-vr") }),
			).check("visibility/dom-labels-in-vr").status,
		).toBe("pass");
	});

	it("XRに関係しない別のレンダラーのループは、検査の対象にしない", () => {
		const preview = `
import * as THREE from 'three';
export function startPreview(canvas) {
	const renderer = new THREE.WebGLRenderer({ canvas });
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 10);
	camera.position.set(0.8, 1.5, -2);
	function animate() {
		requestAnimationFrame(animate);
		renderer.render(scene, camera);
	}
	animate();
}`;
		const result = audit([
			{ path: "App.jsx", text: app() },
			{ path: "preview.js", text: preview },
		]);
		expect(severities(result.findings)).toEqual([]);
	});
});
