import { l } from "../../core/i18n.js";
import { type FunctionNode, isFunction, type Node, pathOf, unwrap } from "../ast.js";
import type { FileModel } from "../file-model.js";
import type { ProjectModel } from "../project-model.js";
import { insideSessionCheck, is3dFile, isR3fFile, promiseUse } from "./match.js";
import { definePitfall, globalCalls, type PitfallContext } from "./pitfall.js";

const RAF = "requestAnimationFrame";
const RAF_PATHS = new Set([RAF, `window.${RAF}`, `self.${RAF}`, `globalThis.${RAF}`]);

const WAIT_MESSAGE = l(
	"window.requestAnimationFrame が呼ばれるのを待っています。単体VRのヘッドセットでは、XRセッション中は呼ばれないため、この待ちは終わらず、続きの処理が実行されません。",
	"This waits for window.requestAnimationFrame to fire. On a standalone headset it does not fire during an XR session, so the wait never ends and the code after it never runs.",
);
const LOOP_MESSAGE = l(
	"window.requestAnimationFrame で回しているループです。単体VRのヘッドセットでは、XRセッション中は呼ばれなくなり、この処理は止まります。",
	"This loop is driven by window.requestAnimationFrame. On a standalone headset it stops being called during an XR session, so this work stops.",
);
const WAIT_HINT = l(
	"次のフレームを待つ必要がなければ、待ちを外してください。処理を一度区切りたいだけなら setTimeout() に置き換えます。描画に合わせたい処理は、XRのフレームでも動く場所（renderer.setAnimationLoop() に渡した関数、React Three Fiberなら useFrame()）に移します。",
	"Drop the wait if the next frame is not really needed, or use setTimeout() when the code only needs to yield. Work that must follow rendering belongs where XR frames arrive: the function given to renderer.setAnimationLoop(), or useFrame() in React Three Fiber.",
);
const LOOP_HINT = l(
	"この処理を、renderer.setAnimationLoop() に渡した関数から呼んでください。XRセッション中も、通常の表示でも毎フレーム呼ばれます。",
	"Call this work from the function given to renderer.setAnimationLoop(). It runs every frame both inside an XR session and on the normal page.",
);
const LOOP_HINT_R3F = l(
	"この処理を useFrame() の中に移してください。React Three Fiberは、XRセッション中も通常の表示でも、毎フレーム useFrame() を呼びます。",
	"Move this work into useFrame(). React Three Fiber calls useFrame() every frame, both inside an XR session and on the normal page.",
);

/** `new Promise(...)` が、window.requestAnimationFrame に呼ばれたときだけ完了する書き方か。 */
function resolvesOnPageFrame(
	file: FileModel,
	executor: Node | null,
	frames: Node[],
	timers: Node[],
): boolean {
	if (!executor) return false;
	// new Promise(requestAnimationFrame)
	if (RAF_PATHS.has(pathOf(executor) ?? "")) return true;
	if (!isFunction(executor)) return false;
	const resolve = executor.params[0];
	if (resolve?.type !== "Identifier") return false;
	const word = new RegExp(`\\b${resolve.name.replace(/\$/g, "\\$")}\\b`);
	const passesResolve = (call: Node) =>
		file.contains(executor, call) && word.test(file.textOf(call));
	if (!frames.some(passesResolve)) return false;
	// タイマーでも完了するなら、待ち時間に上限がある
	return !timers.some(passesResolve);
}

function findWaits({ project, report }: PitfallContext): void {
	for (const file of project.files) {
		if (!file.text.includes(RAF)) continue;
		const frames = globalCalls(file, RAF);
		const timers = globalCalls(file, "setTimeout", "setInterval");
		for (const node of file.nodes("NewExpression")) {
			if (pathOf(node.callee) !== "Promise") continue;
			if (!resolvesOnPageFrame(file, unwrap(node.arguments[0]), frames, timers)) continue;
			if (promiseUse(file, node) === "bounded") continue;
			if (insideSessionCheck(project, file, node)) continue;
			report({ file, node, message: WAIT_MESSAGE, hint: WAIT_HINT });
		}
	}
}

/** そのループが、レンダラーの描画まで行うか（描画ループは session/raf-render-loop が見る）。 */
function renders(project: ProjectModel, fn: FunctionNode, file: FileModel): boolean {
	return project
		.reachableFrom({ fn, file })
		.some((target) => project.renderCallsIn(target).length > 0);
}

function findLoops({ project, report }: PitfallContext): void {
	const roots = project.loopRoots.filter((root) => root.kind === "raf");
	const seen = new Set<FunctionNode>();
	for (const root of roots) {
		if (seen.has(root.fn)) continue;
		seen.add(root.fn);
		if (!is3dFile(root.file)) continue;
		// 呼ばれた先で自分をもう一度予約しているものだけがループ。1回きりの予約は対象にしない
		const reachable = new Set(
			project.reachableFrom({ fn: root.fn, file: root.file }).map((target) => target.fn),
		);
		const again = roots.find((site) => {
			if (site.fn !== root.fn) return false;
			const owner = project.executionOwner(site.siteFile, site.site);
			return owner !== null && reachable.has(owner);
		});
		if (!again) continue;
		if (project.usesXr && renders(project, root.fn, root.file)) continue;
		if (project.mentionsPresenting(root.file, root.fn)) continue;
		if (insideSessionCheck(project, again.siteFile, again.site)) continue;
		report({
			file: again.siteFile,
			node: again.site,
			message: LOOP_MESSAGE,
			hint: project.usesR3F || isR3fFile(again.siteFile) ? LOOP_HINT_R3F : LOOP_HINT,
		});
	}
}

export const pageAnimationFrame = definePitfall({
	name: "page-animation-frame",
	severity: "warning",
	title: l(
		"window.requestAnimationFrame に頼らずに処理を進めている",
		"Work does not depend on window.requestAnimationFrame",
	),
	symptom: l(
		"XRセッションに入ると、アニメーションや更新の処理が止まります。次のフレームを待つ処理は、いつまでも先へ進みません。セッションを使わないふつうのページでは動きます。",
		"After entering an XR session, animations and updates stop, and code that waits for the next frame never continues. The page works without a session.",
	),
	cause: l(
		"window.requestAnimationFrame は、ページ本体を描くときに呼ばれます。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれないので、コールバックが呼ばれません。XRセッション中のフレームは XRSession.requestAnimationFrame に届きます。Three.jsの renderer.setAnimationLoop() と、React Three Fiberの useFrame() は、どちらのフレームでも動きます。",
		"window.requestAnimationFrame fires when the page itself is drawn. On a standalone headset the page is not drawn during an XR session, so the callback is not called. Frames of an XR session arrive through XRSession.requestAnimationFrame. renderer.setAnimationLoop() in Three.js and useFrame() in React Three Fiber run on both kinds of frame.",
	),
	message: LOOP_MESSAGE,
	fix: l(
		"毎フレームの処理は、XRのフレームでも動く場所に移してください。Three.jsなら renderer.setAnimationLoop() に渡した関数、React Three Fiberなら useFrame() の中です。次のフレームを待つだけの処理は、待ちを外すか、setTimeout() に置き換えます。",
		"Move per-frame work to a place that also runs on XR frames: the function given to renderer.setAnimationLoop() in Three.js, or useFrame() in React Three Fiber. Where code only waits for the next frame, drop the wait or use setTimeout().",
	),
	evidence: {
		level: "docs",
		date: "2026-11-26",
		where: l(
			"MDNの XRSession.requestAnimationFrame() に、没入型のセッション中は window.requestAnimationFrame が動く保証はないと書かれています。この項目そのものは実機で確かめていません。同じ原因（ページ本体が描かれない）で起きる pitfall/image-decode-wait は、Picoで確かめています。",
			"MDN's page for XRSession.requestAnimationFrame() says there is no guarantee that window.requestAnimationFrame works during an immersive session. This item itself has not been checked on a device. pitfall/image-decode-wait, which has the same cause (the page is not drawn), was confirmed on Pico.",
		),
		reproduce: l(
			"ページを別のタブの裏に回すと、ページ本体が描かれなくなり、window.requestAnimationFrame は呼ばれなくなります。この状態で、止まる処理がないかをPCで確かめられます。Chrome 158で試したところ、requestAnimationFrame のループは1秒に0回になり、requestAnimationFrame を待つPromiseは完了せず、タイマーで回すループと、タイマーでも完了するようにした待ちは動き続けました（2026-11-26）。",
			"Putting the page behind another tab stops the page from being drawn, and window.requestAnimationFrame stops firing. In that state you can check on a PC whether anything stops. Tried with Chrome 158 on 2026-11-26: a requestAnimationFrame loop ran 0 times a second and a promise waiting for requestAnimationFrame never settled, while a loop on a timer and a wait that a timer also completes kept working.",
		),
	},
	references: ["https://developer.mozilla.org/en-US/docs/Web/API/XRSession/requestAnimationFrame"],
	examples: {
		bad: [
			{
				label: l(
					"コンポーネントの中で、自前の requestAnimationFrame ループを回している",
					"A component runs its own requestAnimationFrame loop",
				),
				code: `
import { useEffect, useRef } from "react";

export function Spinner() {
	const mesh = useRef(null);
	useEffect(() => {
		let id = 0;
		const tick = () => {
			mesh.current.rotation.y += 0.01;
			id = requestAnimationFrame(tick);
		};
		id = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(id);
	}, []);
	return (
		<mesh ref={mesh}>
			<boxGeometry />
		</mesh>
	);
}
`,
			},
			{
				label: l("次のフレームを await している", "Awaiting the next frame"),
				code: `
import * as THREE from "three";

export async function reveal(mesh) {
	mesh.visible = false;
	await new Promise((resolve) => requestAnimationFrame(resolve));
	mesh.material = new THREE.MeshBasicMaterial({ color: "white" });
	mesh.visible = true;
}
`,
			},
			{
				label: l(
					"素のThree.jsで、描画とは別に回している更新ループ",
					"Plain Three.js: an update loop separate from rendering",
				),
				code: `
import * as THREE from "three";

const clock = new THREE.Clock();
const mixers = [];

function updateAnimations() {
	const delta = clock.getDelta();
	for (const mixer of mixers) mixer.update(delta);
	window.requestAnimationFrame(updateAnimations);
}
updateAnimations();
`,
				path: "example.js",
			},
		],
		good: [
			{
				label: l("useFrame で毎フレームの処理を行う", "Per-frame work in useFrame"),
				code: `
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";

export function Spinner() {
	const mesh = useRef(null);
	// XRセッション中も、通常の表示でも毎フレーム呼ばれる
	useFrame((state, delta) => {
		mesh.current.rotation.y += delta * 0.6;
	});
	return (
		<mesh ref={mesh}>
			<boxGeometry />
		</mesh>
	);
}
`,
			},
			{
				label: l("タイマーでも先へ進むようにしてある待ち", "A wait that a timer also completes"),
				code: `
import * as THREE from "three";

export async function reveal(mesh) {
	mesh.visible = false;
	await new Promise((resolve) => {
		requestAnimationFrame(resolve);
		setTimeout(resolve, 100);
	});
	mesh.material = new THREE.MeshBasicMaterial({ color: "white" });
	mesh.visible = true;
}
`,
			},
			{
				label: l(
					"素のThree.jsで、setAnimationLoop の中から更新している",
					"Plain Three.js: updating from setAnimationLoop",
				),
				code: `
import * as THREE from "three";

const clock = new THREE.Clock();
const mixers = [];

renderer.setAnimationLoop(() => {
	const delta = clock.getDelta();
	for (const mixer of mixers) mixer.update(delta);
	renderer.render(scene, camera);
});
`,
				path: "example.js",
			},
			{
				label: l(
					"XRセッション中かどうかを見て分けているループ",
					"A loop that checks whether an XR session is running",
				),
				code: `
import * as THREE from "three";

function previewLoop() {
	if (renderer.xr.isPresenting) return;
	updatePreview();
	requestAnimationFrame(previewLoop);
}
previewLoop();
`,
				path: "example.js",
			},
			{
				label: l("1回だけの予約（ループではない）", "A single request, not a loop"),
				code: `
import * as THREE from "three";

window.addEventListener("resize", () => {
	requestAnimationFrame(() => {
		camera.aspect = window.innerWidth / window.innerHeight;
		camera.updateProjectionMatrix();
	});
});
`,
				path: "example.js",
			},
		],
	},
	find(context) {
		findWaits(context);
		findLoops(context);
	},
});
