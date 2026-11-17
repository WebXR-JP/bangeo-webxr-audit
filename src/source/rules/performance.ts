import type * as t from "@babel/types";
import { BUDGET_REFERENCES } from "../../core/budgets.js";
import { l } from "../../core/i18n.js";
import {
	type FunctionNode,
	methodCall,
	type Node,
	numberValue,
	objectPropertyValue,
	pathOf,
	unwrap,
} from "../ast.js";
import { type FileModel, isThreeSource } from "../file-model.js";
import { defineRule, type SourceRule } from "../rule.js";
import { SKIP_NO_XR } from "./session.js";

// ---- performance/allocation-in-loop ----

const HEAVY_EXACT = new Set([
	"Mesh",
	"InstancedMesh",
	"SkinnedMesh",
	"BatchedMesh",
	"Line",
	"LineSegments",
	"LineLoop",
	"Points",
	"Sprite",
	"Group",
	"Object3D",
	"PointLight",
	"SpotLight",
	"DirectionalLight",
	"RectAreaLight",
	"HemisphereLight",
	"AmbientLight",
]);
const HEAVY_SUFFIX = /(Geometry|Material|Texture|RenderTarget|Helper)$/;
const MATH_TYPES = new Set([
	"Vector2",
	"Vector3",
	"Vector4",
	"Quaternion",
	"Euler",
	"Matrix3",
	"Matrix4",
	"Color",
	"Box2",
	"Box3",
	"Sphere",
	"Ray",
	"Plane",
	"Line3",
	"Triangle",
	"Frustum",
	"Spherical",
	"Cylindrical",
	"Raycaster",
]);

/** Three.jsのクラスを生成しているなら、そのクラス名。 */
function threeClass(file: FileModel, node: t.NewExpression): string | null {
	const path = pathOf(node.callee);
	if (path === null) return null;
	const head = path.split(".")[0] as string;
	const binding = file.imports.get(head);
	if (binding) {
		if (!isThreeSource(binding.source)) return null;
	} else if (head !== "THREE" && file.classNamed(head)) {
		return null;
	}
	return file.className(node);
}

function insideIteration(file: FileModel, node: Node, root: Node): boolean {
	for (const ancestor of file.ancestorsOf(node)) {
		if (ancestor === root) return false;
		switch (ancestor.type) {
			case "ForStatement":
			case "ForInStatement":
			case "ForOfStatement":
			case "WhileStatement":
			case "DoWhileStatement":
			case "ArrowFunctionExpression":
			case "FunctionExpression":
				return true;
			default:
				break;
		}
	}
	return false;
}

const allocationInLoop = defineRule(
	{
		id: "performance/allocation-in-loop",
		category: "performance",
		severity: "warning",
		title: l(
			"描画ループの中でオブジェクトを作り続けていない",
			"The render loop does not keep allocating objects",
		),
		description: l(
			"XRでは毎秒72回以上、決まった時間内に1フレームを描き終える必要があります。描画ループの中でジオメトリーやマテリアルを毎フレーム生成するとGPUリソースが増え続け、一時的なベクトルの大量生成はガベージコレクションによるコマ落ちにつながります。",
			"XR has to finish each frame on time, at least 72 times per second. Creating geometries or materials every frame leaks GPU resources, and allocating many temporary vectors leads to dropped frames from garbage collection.",
		),
		references: [BUDGET_REFERENCES.metaPerf],
	},
	({ project, report }) => {
		if (project.loopRoots.length === 0) {
			return l("描画ループが見つかりません。", "No render loop was found.");
		}
		const temporaries = new Map<
			FunctionNode,
			{ file: FileModel; first: Node; weight: number; count: number }
		>();
		const addTemporary = (file: FileModel, node: Node) => {
			const context = project.loopContext(file, node);
			if (!context || context.conditional) return;
			const owner = project.executionOwner(file, node);
			if (!owner) return;
			const weight = insideIteration(file, node, owner) ? 10 : 1;
			const entry = temporaries.get(owner);
			if (entry) {
				entry.weight += weight;
				entry.count += 1;
			} else {
				temporaries.set(owner, { file, first: node, weight, count: 1 });
			}
		};

		for (const file of project.files) {
			for (const node of file.nodes("NewExpression")) {
				const name = threeClass(file, node);
				if (name === null) continue;
				if (MATH_TYPES.has(name)) {
					addTemporary(file, node);
					continue;
				}
				if (!HEAVY_EXACT.has(name) && !HEAVY_SUFFIX.test(name)) continue;
				const context = project.loopContext(file, node);
				if (!context || context.conditional) continue;
				report({
					file,
					node,
					message: l(
						`描画ループの中で毎フレーム new ${name}() を生成しています。`,
						`new ${name}() is created every frame inside the render loop.`,
					),
					hint: l(
						"ループの外で一度だけ生成して使い回してください。不要になったジオメトリー、マテリアル、テクスチャーは dispose() で解放します。",
						"Create it once outside the loop and reuse it. Release geometries, materials and textures you no longer need with dispose().",
					),
					data: { type: name },
				});
			}
			for (const call of file.methodCalls("clone")) {
				if ((call.arguments as Node[]).length === 0) addTemporary(file, call);
			}
		}

		for (const entry of temporaries.values()) {
			if (entry.weight < 3) continue;
			report({
				file: entry.file,
				node: entry.first,
				severity: "info",
				message: l(
					`描画ループの中で一時オブジェクト（Vector3 など）を毎フレーム ${entry.count} 箇所で生成しています。`,
					`The render loop allocates temporary objects (Vector3 and the like) in ${entry.count} place(s) every frame.`,
				),
				hint: l(
					"モジュールの先頭などに作業用のオブジェクトを用意し、set() や copy() で使い回してください。",
					"Keep scratch objects at module scope and reuse them with set() or copy().",
				),
				data: { allocations: entry.count },
			});
		}
		return undefined;
	},
);

// ---- performance/raycast-entire-scene ----

const raycastEntireScene = defineRule(
	{
		id: "performance/raycast-entire-scene",
		category: "performance",
		severity: "warning",
		title: l(
			"毎フレームのレイキャストがシーン全体を対象にしていない",
			"Per-frame raycasts do not test the whole scene",
		),
		description: l(
			"Raycaster.intersectObjects(scene.children, true) はシーン内の全メッシュの全三角形を調べます。これを毎フレーム実行するとCPU時間を大きく使い、XRのフレーム時間に収まらなくなります。",
			"Raycaster.intersectObjects(scene.children, true) tests every triangle of every mesh in the scene. Doing this each frame costs a lot of CPU time and blows the XR frame budget.",
		),
	},
	({ project, report }) => {
		if (project.loopRoots.length === 0) {
			return l("描画ループが見つかりません。", "No render loop was found.");
		}
		for (const file of project.files) {
			for (const call of file.methodCalls("intersectObjects", "intersectObject")) {
				if (!project.loopContext(file, call)) continue;
				const target = pathOf((call.arguments as Node[])[0]);
				if (target === null) continue;
				const scene = target.endsWith(".children") ? target.slice(0, -".children".length) : target;
				if (!project.isScenePath(scene)) continue;
				report({
					file,
					node: call,
					message: l(
						`描画ループの中で、シーン全体（${target}）を対象にレイキャストしています。`,
						`The render loop raycasts against the whole scene (${target}).`,
					),
					hint: l(
						"選択や当たり判定の対象になるオブジェクトだけを配列にまとめて渡してください。",
						"Pass an array holding only the objects that can actually be selected or hit.",
					),
				});
			}
		}
		return undefined;
	},
);

// ---- performance/postprocessing-in-xr ----

const postprocessingInXr = defineRule(
	{
		id: "performance/postprocessing-in-xr",
		category: "performance",
		severity: "warning",
		title: l(
			"XRセッション中にポストプロセスを使っていない",
			"Post-processing is not used during XR sessions",
		),
		description: l(
			"three/addons の EffectComposer はXRのステレオ描画を前提にしていません。XRセッション中にそのまま使うと、正しく表示されないか、全画面パスの追加で負荷が大きく増えます。",
			"EffectComposer from three/addons is not built for stereo XR rendering. Used as-is during an XR session, it either renders incorrectly or adds costly full-screen passes.",
		),
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		// 使っている効果（RenderPass と OutputPass は効果ではないので除く）
		const effects = new Set<string>();
		for (const file of project.files) {
			for (const binding of file.imports.values()) {
				if (!isThreeSource(binding.source) || !/postprocessing\//.test(binding.source)) continue;
				if (
					!/Pass$/.test(binding.imported) ||
					binding.imported === "RenderPass" ||
					binding.imported === "OutputPass"
				)
					continue;
				effects.add(binding.imported);
			}
		}
		const list = [...effects].join(", ");
		let found = false;
		for (const file of project.files) {
			for (const binding of file.imports.values()) {
				const isComposer =
					(binding.imported === "EffectComposer" && isThreeSource(binding.source)) ||
					binding.source === "postprocessing";
				if (!isComposer) continue;
				found = true;
				if (/isPresenting/.test(file.text)) break;
				report({
					file,
					node: binding.node,
					data: { effects: list },
					message: l(
						`EffectComposer によるポストエフェクトを使っています${list ? `（${list}）` : ""}。XRでは左右の目のぶんを描いたうえで効果の数だけ画面全体を描き直すため、正しく表示されないか、負荷が大きく増えます。`,
						`Post-processing with EffectComposer is used${list ? ` (${list})` : ""}. In XR both eyes are rendered and the whole image is redrawn once per effect, so it renders incorrectly or becomes very expensive.`,
					),
					hint: l(
						"`if (renderer.xr.isPresenting) renderer.render(scene, camera); else composer.render();` のように、XRセッション中は直接描画する分岐を入れてください。",
						"Branch so that XR renders directly: `if (renderer.xr.isPresenting) renderer.render(scene, camera); else composer.render();`.",
					),
				});
				break;
			}
		}
		if (!found) return l("EffectComposer を使っていません。", "EffectComposer is not used.");
		return undefined;
	},
);

// ---- performance/shadow-map-size ----

const shadowMapSize = defineRule(
	{
		id: "performance/shadow-map-size",
		category: "performance",
		severity: "warning",
		title: l("シャドウマップが大きすぎない", "Shadow maps are not oversized"),
		description: l(
			"シャドウマップの描画は、ライトの視点からシーンをもう一度描くことになり、ドローコールと三角形の予算を消費します。解像度が高いほどピクセル処理も重くなります。",
			"Rendering a shadow map draws the scene again from the light, consuming the draw-call and triangle budget. Higher resolutions also cost more fill rate.",
		),
		references: [BUDGET_REFERENCES.metaWebxrPerf],
	},
	({ project, report, budgets }) => {
		let found = false;
		const reported = new Set<string>();
		const check = (file: FileModel, node: Node, light: string, size: number | null) => {
			found = true;
			if (size === null || size < budgets.shadowMapSize) return;
			const key = `${file.path}:${light}`;
			if (reported.has(key)) return;
			reported.add(key);
			report({
				file,
				node,
				message: l(
					`${light} のシャドウマップが ${size}px です。スタンドアロン型ヘッドセットでは負荷が大きくなります。`,
					`The shadow map of ${light} is ${size}px. This is heavy for standalone headsets.`,
				),
				hint: l(
					"1024〜2048px に下げ、影を落とす範囲（shadow.camera の範囲）を必要な部分に絞ってください。動かない影はライトマップへの焼き込みも検討します。",
					"Lower it to 1024-2048px and tighten the shadow camera frustum to the area that needs shadows. Consider baking static shadows into lightmaps.",
				),
				data: { size },
			});
		};
		for (const file of project.files) {
			for (const node of file.nodes("AssignmentExpression")) {
				const path = pathOf(node.left);
				const match =
					path === null ? null : /^(.+)\.shadow\.mapSize\.(width|height|x|y)$/.exec(path);
				if (match) check(file, node, match[1] as string, numberValue(node.right));
			}
			for (const call of file.methodCalls("set", "setScalar")) {
				const object = pathOf(methodCall(call)?.object);
				const match = object === null ? null : /^(.+)\.shadow\.mapSize$/.exec(object);
				if (!match) continue;
				const sizes = (call.arguments as Node[]).map((argument) => numberValue(argument));
				const known = sizes.filter((size): size is number => size !== null);
				check(file, call, match[1] as string, known.length > 0 ? Math.max(...known) : null);
			}
		}
		if (!found)
			return l("シャドウマップの解像度を指定していません。", "No shadow map size is set.");
		return undefined;
	},
);

// ---- performance/foveation-disabled ----

const foveationDisabled = defineRule(
	{
		id: "performance/foveation-disabled",
		category: "performance",
		severity: "info",
		title: l(
			"固定中心窩レンダリングを無効にしていない",
			"Fixed foveated rendering is not disabled",
		),
		description: l(
			"固定中心窩レンダリングは視野の周辺の解像度を下げてGPUの負荷を減らします。renderer.xr.setFoveation(0) はこれを無効にします。",
			"Fixed foveated rendering lowers the resolution at the edges of the view to reduce GPU load. renderer.xr.setFoveation(0) turns it off.",
		),
	},
	({ project, report }) => {
		let found = false;
		for (const file of project.files) {
			for (const call of file.methodCalls("setFoveation")) {
				found = true;
				if (numberValue((call.arguments as Node[])[0]) !== 0) continue;
				report({
					file,
					node: call,
					message: l(
						"renderer.xr.setFoveation(0) で固定中心窩レンダリングを無効にしています。",
						"renderer.xr.setFoveation(0) disables fixed foveated rendering.",
					),
					hint: l(
						"周辺の粗さが問題にならない限り、既定値のままにするか 0 より大きい値にしてください。",
						"Unless the lower peripheral resolution is a problem, keep the default or use a value above 0.",
					),
				});
			}
		}
		if (!found)
			return l(
				"renderer.xr.setFoveation() を使っていません。",
				"renderer.xr.setFoveation() is not used.",
			);
		return undefined;
	},
);

// ---- performance/framebuffer-scale ----

const SCALE_MAX = 1.2;

const framebufferScale = defineRule(
	{
		id: "performance/framebuffer-scale",
		category: "performance",
		severity: "warning",
		title: l(
			"XRの描画解像度を上げすぎていない",
			"The XR render resolution is not scaled up too far",
		),
		description: l(
			"renderer.xr.setFramebufferScaleFactor() に1より大きい値を渡すと、描画するピクセル数は倍率の2乗で増えます。スタンドアロン型ヘッドセットはピクセル処理が負荷の中心になりやすく、フレームレートの低下に直結します。",
			"Passing a value above 1 to renderer.xr.setFramebufferScaleFactor() increases the pixel count by the square of the factor. Standalone headsets are usually fill-rate bound, so this directly costs frame rate.",
		),
		references: [BUDGET_REFERENCES.metaWebxrPerf],
	},
	({ project, report }) => {
		let found = false;
		for (const file of project.files) {
			for (const call of file.methodCalls("setFramebufferScaleFactor")) {
				found = true;
				const scale = numberValue((call.arguments as Node[])[0]);
				if (scale === null || scale <= SCALE_MAX) continue;
				const pixels = Math.round(scale * scale * 100) / 100;
				report({
					file,
					node: call,
					message: l(
						`XRの描画解像度を ${scale} 倍にしています。描画するピクセル数は約 ${pixels} 倍になります。`,
						`The XR render resolution is scaled to ${scale}. That is about ${pixels} times as many pixels to draw.`,
					),
					hint: l(
						"実機でフレームレートを確認し、維持できない場合は 1.0 に近づけてください。",
						"Check the frame rate on a device and move closer to 1.0 if it cannot be held.",
					),
					data: { scale },
				});
			}
		}
		if (!found) {
			return l(
				"renderer.xr.setFramebufferScaleFactor() を使っていません。",
				"renderer.xr.setFramebufferScaleFactor() is not used.",
			);
		}
		return undefined;
	},
);

// ---- performance/transmission-material ----

const transmissionMaterial = defineRule(
	{
		id: "performance/transmission-material",
		category: "performance",
		severity: "warning",
		title: l("透過（transmission）マテリアルを使っていない", "No transmission materials are used"),
		description: l(
			"MeshPhysicalMaterial の transmission を使うと、Three.jsは透過の背景用にシーンを追加で描画します。XRでは左右の目それぞれで行われるため、負荷が大きく増えます。",
			"With MeshPhysicalMaterial transmission, Three.js renders the scene an extra time for the refracted background. In XR this happens for each eye, which is very costly.",
		),
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		for (const file of project.files) {
			for (const node of file.nodes("NewExpression")) {
				if (file.className(node) !== "MeshPhysicalMaterial") continue;
				const options = unwrap((node.arguments as Node[])[0]);
				if (options?.type !== "ObjectExpression") continue;
				const value = numberValue(objectPropertyValue(options, "transmission"));
				if (value === null || value <= 0) continue;
				report({
					file,
					node,
					message: l(
						`transmission: ${value} のマテリアルを使っています。XRではシーンの追加描画が発生し、負荷が大きく増えます。`,
						`A material with transmission: ${value} is used. In XR this triggers an extra scene render and is very costly.`,
					),
					hint: l(
						"XRでは transparent と opacity による半透明、または環境マップの映り込みで代用できないか検討してください。",
						"For XR, consider plain transparency (transparent and opacity) or environment-map reflections instead.",
					),
					data: { transmission: value },
				});
			}
			for (const node of file.nodes("AssignmentExpression")) {
				const path = pathOf(node.left);
				if (path === null || !path.endsWith(".transmission")) continue;
				const value = numberValue(node.right);
				if (value === null || value <= 0) continue;
				report({
					file,
					node,
					message: l(
						`transmission を ${value} に設定しています。XRではシーンの追加描画が発生し、負荷が大きく増えます。`,
						`transmission is set to ${value}. In XR this triggers an extra scene render and is very costly.`,
					),
					hint: l(
						"XRでは transparent と opacity による半透明、または環境マップの映り込みで代用できないか検討してください。",
						"For XR, consider plain transparency (transparent and opacity) or environment-map reflections instead.",
					),
					data: { transmission: value },
				});
			}
		}
		return undefined;
	},
);

export const performanceRules: SourceRule[] = [
	allocationInLoop,
	raycastEntireScene,
	postprocessingInXr,
	shadowMapSize,
	foveationDisabled,
	framebufferScale,
	transmissionMaterial,
];
