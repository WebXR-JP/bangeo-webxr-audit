/**
 * 実行中のThree.jsシーンを検査する。
 *
 * ブラウザーでもNode.jsでも動く。three をimportせず、isMesh などの目印でオブジェクトを見分けるので、
 * どのバージョンのThree.jsのシーンでも渡せる。
 *
 * ソースコードの検査では分からない、実際のオブジェクトの数・大きさ・位置を対象にする。
 */
import {
	BUDGET_REFERENCES,
	type BudgetOverrides,
	type Budgets,
	degToDmm,
	resolveBudgets,
} from "../core/budgets.js";
import { l } from "../core/i18n.js";
import { summarize, toCheckResult } from "../core/report.js";
import type {
	AuditSummary,
	CheckResult,
	Finding,
	L10n,
	RuleMeta,
	Severity,
} from "../core/types.js";

// biome-ignore lint/suspicious/noExplicitAny: Three.jsのオブジェクトを型に依存せず読むため
type Obj = any;

export interface SceneAuditInput {
	scene: unknown;
	camera?: unknown;
	renderer?: unknown;
	budgets?: BudgetOverrides;
	/** 視点の位置（ワールド座標）。省略すると、XRセッション中はカメラ、それ以外は立った目の高さを仮定する。 */
	viewer?: { position: [number, number, number] };
}

export interface SceneStats {
	/** 片目ぶんのドローコール数（影の描画を除く） */
	drawCalls: number;
	/** 片目ぶんの三角形数 */
	triangles: number;
	/** 両眼と影の描画を含めた、1フレームの推定ドローコール数 */
	frameDrawCalls: number;
	/** 両眼と影の描画を含めた、1フレームの推定三角形数 */
	frameTriangles: number;
	meshes: number;
	directLights: number;
	shadowLights: number;
	textures: number;
	/** 非圧縮テクスチャーの推定GPUメモリー（MB） */
	textureMemoryMB: number;
}

export interface SceneAuditResult {
	checks: CheckResult[];
	summary: AuditSummary;
	stats: SceneStats;
	viewer: { position: [number, number, number]; assumed: boolean };
}

function meta(
	id: string,
	category: RuleMeta["category"],
	severity: Severity,
	title: L10n,
	description: L10n,
	references?: string[],
): RuleMeta {
	return {
		id,
		layer: "scene",
		category,
		severity,
		title,
		description,
		...(references ? { references } : {}),
	};
}

const RULES = {
	drawCalls: meta(
		"performance/scene-draw-calls",
		"performance",
		"warning",
		l("ドローコール数が予算に収まっている", "Draw calls fit the budget"),
		l(
			"XRでは同じシーンを左右の目のぶん描きます。ドローコールが多いとCPU側の処理が1フレームの時間に収まらなくなります。",
			"XR draws the scene once per eye. Too many draw calls keep the CPU from finishing a frame on time.",
		),
		[BUDGET_REFERENCES.metaPerf],
	),
	triangles: meta(
		"performance/scene-triangles",
		"performance",
		"warning",
		l("三角形数が予算に収まっている", "Triangle count fits the budget"),
		l(
			"1フレームに描く三角形の数です。左右の目のぶんと、影の描画のぶんを含めて見積もります。",
			"Triangles drawn per frame, estimated for both eyes plus shadow rendering.",
		),
		[BUDGET_REFERENCES.metaPerf],
	),
	lights: meta(
		"performance/scene-lights",
		"performance",
		"warning",
		l("リアルタイムのライトと影が多すぎない", "Not too many real-time lights and shadows"),
		l(
			"ライトが増えるほどシェーダーの計算が重くなり、影を落とすライトはシーンをもう一度描きます。点光源の影は6方向ぶんの描画になります。",
			"Each light makes shading more expensive, and each shadow-casting light renders the scene again. A point-light shadow renders six times.",
		),
		[BUDGET_REFERENCES.metaWebxrPerf],
	),
	textures: meta(
		"performance/scene-textures",
		"performance",
		"warning",
		l("テクスチャーが大きすぎない", "Textures are not oversized"),
		l(
			"テクスチャーはファイルサイズではなく、展開後の大きさ（幅 × 高さ × 4バイト、ミップマップで約1.33倍）でGPUメモリーを使います。",
			"A texture costs GPU memory by its decoded size (width × height × 4 bytes, about 1.33× with mipmaps), not by its file size.",
		),
		[BUDGET_REFERENCES.metaWebxrPerf],
	),
	uiDistance: meta(
		"comfort/ui-too-close",
		"comfort",
		"warning",
		l("UIや文字が顔に近すぎない", "UI and text are not too close to the face"),
		l(
			"近すぎる物を見続けると目が疲れます。Metaのガイドラインは、長く見る物を0.5m以上離すこと、メニューやGUIは1m前後が快適であることを示しています。",
			"Looking at something too close strains the eyes. Meta's guidelines ask to keep anything viewed for long at least 0.5 m away, with about 1 m being comfortable for menus and GUI.",
		),
		[BUDGET_REFERENCES.metaDisplay],
	),
	textSize: meta(
		"visibility/text-too-small",
		"visibility",
		"warning",
		l("文字が読める大きさで表示されている", "Text is large enough to read"),
		l(
			"文字の読みやすさは、実寸ではなく見かけの大きさ（視角）で決まります。本文の目安は24dmm（1m先で24mm、約1.37°）です。",
			"Legibility depends on apparent (angular) size, not physical size. The guideline for body text is 24 dmm (24 mm at 1 m, about 1.37°).",
		),
		[BUDGET_REFERENCES.dmm],
	),
	headLocked: meta(
		"comfort/head-locked-content",
		"comfort",
		"info",
		l("頭に固定された表示が視界を塞いでいない", "Head-locked content does not block the view"),
		l(
			"カメラの子にした物は、頭を動かしても常に視界の同じ位置に付いてきます。大きな物や近い物を固定すると、周囲が見えにくくなり不快感につながります。",
			"Children of the camera stay at the same spot in view as the head moves. Large or close head-locked content hides the surroundings and causes discomfort.",
		),
		[BUDGET_REFERENCES.metaComfort],
	),
};

function label(object: Obj): string {
	const name = typeof object.name === "string" && object.name !== "" ? object.name : "";
	return name ? `${object.type ?? "Object3D"} "${name}"` : String(object.type ?? "Object3D");
}

function worldPosition(object: Obj): [number, number, number] {
	const e = object.matrixWorld?.elements;
	return e ? [e[12], e[13], e[14]] : [0, 0, 0];
}

/** ワールド行列から、縦方向（Y軸）の拡大率を求める。 */
function worldScaleY(object: Obj): number {
	const e = object.matrixWorld?.elements;
	return e ? Math.hypot(e[4], e[5], e[6]) : 1;
}

function distance(a: [number, number, number], b: [number, number, number]): number {
	return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function isUnderCamera(object: Obj, camera: Obj): boolean {
	for (let current = object.parent; current; current = current.parent) {
		if (current === camera || current.isCamera) return true;
	}
	return false;
}

/** 文字として表示しているオブジェクトなら、そのフォントサイズ（ワールド座標での高さ）。 */
function textSize(object: Obj): number | null {
	const annotated = object.userData?.xrAudit;
	if (annotated?.role === "text" && typeof annotated.fontSize === "number")
		return annotated.fontSize * worldScaleY(object);
	// troika-three-text
	if (typeof object.text === "string" && typeof object.fontSize === "number")
		return object.fontSize * worldScaleY(object);
	// three/addons の TextGeometry
	if (object.geometry?.type === "TextGeometry") {
		const size = object.geometry.parameters?.options?.size ?? object.geometry.parameters?.size;
		if (typeof size === "number") return size * worldScaleY(object);
	}
	return null;
}

function isUi(object: Obj): boolean {
	if (object.userData?.xrAudit?.role === "ui") return true;
	if (object.isUI === true) return true;
	// three/addons の HTMLMesh
	return Boolean(object.material?.map?.dom);
}

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

export function auditScene(input: SceneAuditInput): SceneAuditResult {
	const scene = input.scene as Obj;
	const camera = (input.camera ?? null) as Obj;
	const renderer = (input.renderer ?? null) as Obj;
	const budgets: Budgets = resolveBudgets(input.budgets);
	if (typeof scene?.updateMatrixWorld === "function") scene.updateMatrixWorld(true);

	const presenting = Boolean(renderer?.xr?.isPresenting);
	let viewer: [number, number, number];
	let assumed = false;
	if (input.viewer) viewer = input.viewer.position;
	else if (presenting && camera) viewer = worldPosition(camera);
	else {
		// XRセッション外では、カメラリグ（なければ原点）に立ったときの目の位置を仮定する
		const rig =
			camera?.parent && !camera.parent.isScene
				? worldPosition(camera.parent)
				: ([0, 0, 0] as [number, number, number]);
		viewer = [rig[0], rig[1] + budgets.eyeHeight, rig[2]];
		assumed = true;
	}

	const findings: Record<keyof typeof RULES, Finding[]> = {
		drawCalls: [],
		triangles: [],
		lights: [],
		textures: [],
		uiDistance: [],
		textSize: [],
		headLocked: [],
	};
	const add = (
		rule: keyof typeof RULES,
		severity: Severity,
		target: string,
		message: L10n,
		hint: L10n,
		data?: Finding["data"],
	) => {
		const ruleMeta = RULES[rule];
		findings[rule].push({
			ruleId: ruleMeta.id,
			layer: "scene",
			category: ruleMeta.category,
			severity,
			target,
			message,
			hint,
			...(data ? { data } : {}),
		});
	};

	let drawCalls = 0;
	let triangles = 0;
	let meshes = 0;
	let casterCalls = 0;
	let casterTriangles = 0;
	let directLights = 0;
	let shadowPasses = 0;
	let shadowLights = 0;
	let texts = 0;
	let uiObjects = 0;
	const textures = new Map<string, Obj>();
	const collectTextures = (material: Obj) => {
		if (!material) return;
		for (const key in material) {
			const value = material[key];
			if (value?.isTexture && typeof value.uuid === "string") textures.set(value.uuid, value);
		}
	};
	if (scene?.background?.isTexture) textures.set(scene.background.uuid, scene.background);
	if (scene?.environment?.isTexture) textures.set(scene.environment.uuid, scene.environment);

	const visit = (object: Obj) => {
		if (!object || object.visible === false) return;
		if (object.isMesh || object.isLine || object.isPoints || object.isSprite) {
			const materials = Array.isArray(object.material) ? object.material : [object.material];
			const calls = Array.isArray(object.material)
				? Math.max(1, object.geometry?.groups?.length ?? 1)
				: 1;
			drawCalls += calls;
			for (const material of materials) collectTextures(material);
			if (object.isMesh) {
				meshes += 1;
				const geometry = object.geometry;
				const count = geometry?.index
					? geometry.index.count
					: (geometry?.attributes?.position?.count ?? 0);
				const instances = object.isInstancedMesh ? (object.count ?? 1) : 1;
				const meshTriangles = Math.floor(count / 3) * instances;
				triangles += meshTriangles;
				if (object.castShadow) {
					casterCalls += calls;
					casterTriangles += meshTriangles;
				}
			}
		}
		if (
			object.isLight &&
			!object.isAmbientLight &&
			!object.isHemisphereLight &&
			!object.isLightProbe
		) {
			directLights += 1;
			if (object.castShadow) {
				shadowLights += 1;
				shadowPasses += object.isPointLight ? 6 : 1;
				const size = Math.max(object.shadow?.mapSize?.x ?? 0, object.shadow?.mapSize?.y ?? 0);
				if (object.isPointLight) {
					add(
						"lights",
						"warning",
						label(object),
						l(
							"点光源が影を落としています。影のために、シーンを6方向ぶん描くことになります。",
							"A point light casts shadows. Its shadow renders the scene in six directions.",
						),
						l(
							"影は平行光源かスポットライトに任せ、点光源の castShadow は外してください。",
							"Leave shadows to a directional or spot light and turn castShadow off on the point light.",
						),
					);
				}
				if (size >= budgets.shadowMapSize) {
					add(
						"lights",
						"warning",
						label(object),
						l(`シャドウマップが ${size}px です。`, `The shadow map is ${size}px.`),
						l(
							"1024〜2048px に下げ、影を落とす範囲を必要な部分に絞ってください。",
							"Lower it to 1024-2048px and tighten the shadow frustum to the area that needs it.",
						),
						{ size },
					);
				}
			}
		}

		const size = textSize(object);
		const ui = size !== null || isUi(object);
		if (ui) {
			uiObjects += 1;
			const gap = distance(worldPosition(object), viewer);
			if (gap < budgets.uiMinDistance) {
				add(
					"uiDistance",
					"warning",
					label(object),
					l(
						`視点から ${round(gap)}m の位置にあります。${budgets.uiMinDistance}m より近い表示は目が疲れます。`,
						`It sits ${round(gap)} m from the viewpoint. Content closer than ${budgets.uiMinDistance} m strains the eyes.`,
					),
					l(
						"1m前後まで離し、そのぶん大きくしてください。",
						"Move it to about 1 m and scale it up to compensate.",
					),
					{ distance: round(gap) },
				);
			}
			if (size !== null) {
				texts += 1;
				const degrees = (2 * Math.atan(size / (2 * Math.max(gap, 1e-6))) * 180) / Math.PI;
				const range = budgets.textAngularSizeDeg;
				if (degrees < range.warn) {
					const severity: Severity = degrees < range.error ? "error" : "warning";
					const wanted = round(2 * gap * Math.tan((range.warn * Math.PI) / 360), 3);
					add(
						"textSize",
						severity,
						label(object),
						l(
							`文字の見かけの大きさが ${round(degrees)}°（約${Math.round(degToDmm(degrees))}dmm）です。${round(gap)}m の距離では小さくて読みにくくなります。`,
							`The text subtends ${round(degrees)}° (about ${Math.round(degToDmm(degrees))} dmm). At ${round(gap)} m it is too small to read comfortably.`,
						),
						l(
							`この距離なら、フォントサイズを ${wanted}（ワールド単位）以上にしてください。`,
							`At this distance, use a font size of at least ${wanted} world units.`,
						),
						{ degrees: round(degrees), distance: round(gap), fontSize: round(size, 3) },
					);
				}
			}
		}
		if (camera && (object.isMesh || object.isSprite) && isUnderCamera(object, camera)) {
			add(
				"headLocked",
				"info",
				label(object),
				l(
					"カメラの子になっていて、頭の動きに付いてきます。",
					"It is a child of the camera and follows the head.",
				),
				l(
					"照準のような小さな表示に限り、メニューなどは空間に置いてください。",
					"Keep this to small elements such as a reticle, and place menus in the world instead.",
				),
			);
		}
		for (const child of object.children ?? []) visit(child);
	};
	visit(scene);

	const frameDrawCalls = drawCalls * 2 + casterCalls * shadowPasses;
	const frameTriangles = triangles * 2 + casterTriangles * shadowPasses;
	const budgetCheck = (
		rule: "drawCalls" | "triangles",
		value: number,
		unitJa: string,
		unitEn: string,
		hint: L10n,
	) => {
		const range = budgets[rule];
		if (value <= range.warn) return;
		const severity: Severity = value > range.error ? "error" : "warning";
		add(
			rule,
			severity,
			"scene",
			l(
				`1フレームの推定${unitJa}は ${value.toLocaleString("en-US")} です（${budgets.device} の目安: ${range.warn.toLocaleString("en-US")}〜${range.error.toLocaleString("en-US")}）。`,
				`Estimated ${unitEn} per frame: ${value.toLocaleString("en-US")} (${budgets.device} guideline: ${range.warn.toLocaleString("en-US")}-${range.error.toLocaleString("en-US")}).`,
			),
			hint,
			{ value, warn: range.warn, error: range.error },
		);
	};
	budgetCheck(
		"drawCalls",
		frameDrawCalls,
		"ドローコール数",
		"draw calls",
		l(
			"同じジオメトリーとマテリアルの物は InstancedMesh にまとめ、動かない物はメッシュを結合してください。",
			"Batch objects that share geometry and material into an InstancedMesh, and merge static meshes.",
		),
	);
	budgetCheck(
		"triangles",
		frameTriangles,
		"三角形数",
		"triangles",
		l(
			"モデルのポリゴン数を減らし、遠くの物にはLOD（簡略化したモデル）を使ってください。",
			"Reduce polygon counts and use LODs for distant objects.",
		),
	);

	if (directLights > budgets.directLights) {
		add(
			"lights",
			"warning",
			"scene",
			l(
				`環境光以外のライトが ${directLights} 個あります。PBRマテリアルを使う場合、ライトは1〜2個が目安です。`,
				`There are ${directLights} direct lights. With PBR materials, one or two lights is the guideline.`,
			),
			l(
				"動かないライトはライトマップやライトプローブに焼き込み、リアルタイムのライトを減らしてください。",
				"Bake static lighting into lightmaps or light probes and reduce real-time lights.",
			),
			{ lights: directLights },
		);
	}
	if (shadowLights > budgets.shadowLights) {
		add(
			"lights",
			"warning",
			"scene",
			l(`影を落とすライトが ${shadowLights} 個あります。`, `${shadowLights} lights cast shadows.`),
			l("影を落とすライトは1個に絞ってください。", "Limit shadow casting to a single light."),
			{ shadowLights },
		);
	}

	let textureBytes = 0;
	for (const texture of textures.values()) {
		const image = texture.image ?? texture.source?.data;
		const width = Number(image?.width ?? image?.videoWidth ?? 0);
		const height = Number(image?.height ?? image?.videoHeight ?? 0);
		if (!width || !height) continue;
		if (texture.isCompressedTexture) continue;
		const faces = texture.isCubeTexture ? 6 : 1;
		const bytes = width * height * 4 * faces * (texture.generateMipmaps === false ? 1 : 4 / 3);
		textureBytes += bytes;
		const longest = Math.max(width, height);
		if (longest > budgets.textureSize.warn) {
			const severity: Severity = longest > budgets.textureSize.error ? "error" : "warning";
			const name = texture.name || `${width}×${height}`;
			add(
				"textures",
				severity,
				`Texture "${name}"`,
				l(
					`${width}×${height}px のテクスチャーです。GPUメモリーを約 ${Math.round(bytes / 1048576)}MB 使います。`,
					`A ${width}×${height}px texture. It takes about ${Math.round(bytes / 1048576)} MB of GPU memory.`,
				),
				l(
					"2048px以下に縮小するか、KTX2（Basis Universal）で圧縮してください。圧縮テクスチャーはGPU上でも小さいままです。",
					"Downscale it to 2048px or less, or compress it with KTX2 (Basis Universal), which stays small on the GPU.",
				),
				{ width, height, megabytes: Math.round(bytes / 1048576) },
			);
		}
	}
	const textureMemoryMB = Math.round(textureBytes / 1048576);
	if (textureMemoryMB > budgets.textureMemoryMB) {
		add(
			"textures",
			"warning",
			"scene",
			l(
				`非圧縮テクスチャーの合計が約 ${textureMemoryMB}MB です。`,
				`Uncompressed textures add up to about ${textureMemoryMB} MB.`,
			),
			l(
				"大きなテクスチャーから順に、縮小かKTX2での圧縮を検討してください。",
				"Start with the largest textures: downscale them or compress them with KTX2.",
			),
			{ megabytes: textureMemoryMB },
		);
	}

	const noUi = l(
		"UIや文字として見分けられるオブジェクトがありません。",
		"No objects recognisable as UI or text were found.",
	);
	const checks: CheckResult[] = [
		toCheckResult(RULES.drawCalls, { findings: findings.drawCalls }),
		toCheckResult(RULES.triangles, { findings: findings.triangles }),
		toCheckResult(RULES.lights, { findings: findings.lights }),
		toCheckResult(RULES.textures, { findings: findings.textures }),
		toCheckResult(
			RULES.uiDistance,
			uiObjects === 0 ? { findings: [], skipReason: noUi } : { findings: findings.uiDistance },
		),
		toCheckResult(
			RULES.textSize,
			texts === 0 ? { findings: [], skipReason: noUi } : { findings: findings.textSize },
		),
		toCheckResult(
			RULES.headLocked,
			camera
				? { findings: findings.headLocked }
				: { findings: [], skipReason: l("カメラが渡されていません。", "No camera was passed.") },
		),
	];

	return {
		checks,
		summary: summarize(checks),
		stats: {
			drawCalls,
			triangles,
			frameDrawCalls,
			frameTriangles,
			meshes,
			directLights,
			shadowLights,
			textures: textures.size,
			textureMemoryMB,
		},
		viewer: { position: viewer, assumed },
	};
}
