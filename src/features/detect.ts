/**
 * プロジェクトがどのWebXR機能を使っているかを、ソースコードから読み取る。
 */
import {
	booleanValue,
	type Node,
	numberValue,
	objectProperty,
	pathOf,
	stringValue,
	unwrap,
} from "../source/ast.js";
import { type FileModel, isThreeSource } from "../source/file-model.js";
import { ProjectModel } from "../source/project-model.js";
import { FEATURE_BY_ID, FEATURES } from "./catalog.js";

/**
 * - active: 使っている（機能の要求が不要なもの）
 * - required: requiredFeatures で要求している
 * - optional: optionalFeatures で要求している
 * - default: Three.jsのボタンが既定で要求している
 * - unrequested: コードで使っているが、セッション開始時に要求していない
 * - caution: 使っているが、XRでは避けたほうがよい（ポストエフェクトなど）
 * - unused: 使っていない
 */
export type FeatureState =
	| "active"
	| "required"
	| "optional"
	| "default"
	| "unrequested"
	| "caution"
	| "unused";

export interface FeatureEvidence {
	file: string;
	line: number;
	/** 根拠になったコードの抜粋 */
	text: string;
}

export interface FeatureUsage {
	id: string;
	state: FeatureState;
	/** コードの中でこの機能のAPIを実際に使っているか */
	used: boolean;
	evidence: FeatureEvidence[];
}

type Requested = "required" | "optional" | "default";
const REQUEST_RANK: Record<Requested, number> = { required: 3, optional: 2, default: 1 };

function excerpt(file: FileModel, node: { start?: number | null; end?: number | null }): string {
	const text = file.textOf(node).split(/\r?\n/)[0]?.trim() ?? "";
	return text.length > 88 ? `${text.slice(0, 85)}...` : text;
}

/** メソッド呼び出し、プロパティ参照、クラスの利用から機能の利用を見つけるための対応表。 */
const API_SIGNALS: Array<{
	id: string;
	methods?: string[];
	members?: string[];
	classes?: string[];
	imports?: string[];
}> = [
	{
		id: "controllers",
		methods: ["getController", "getControllerGrip"],
		imports: ["XRControllerModelFactory"],
	},
	{
		id: "hand-tracking",
		methods: ["getHand"],
		imports: ["XRHandModelFactory", "OculusHandModel", "OculusHandPointerModel"],
	},
	{
		id: "hit-test",
		methods: ["requestHitTestSource", "requestHitTestSourceForTransientInput", "getHitTestResults"],
	},
	{ id: "anchors", methods: ["createAnchor"], members: ["trackedAnchors"] },
	{
		id: "plane-detection",
		methods: ["initiateRoomCapture"],
		members: ["detectedPlanes"],
		imports: ["XRPlanes"],
	},
	{ id: "mesh-detection", members: ["detectedMeshes"] },
	{
		id: "depth-sensing",
		methods: ["getDepthInformation", "getDepthTexture", "getDepthSensingMesh"],
		members: ["depthSensing"],
	},
	{
		id: "light-estimation",
		methods: ["requestLightProbe", "getLightEstimate"],
		imports: ["XREstimatedLight"],
	},
	{ id: "dom-overlay", members: ["domOverlay", "domOverlayState"] },
	{
		id: "layers",
		methods: [
			"createQuadLayer",
			"createCylinderLayer",
			"createEquirectLayer",
			"createCubeLayer",
			"createProjectionLayer",
		],
		classes: ["XRWebGLBinding", "XRMediaBinding"],
	},
];

export function detectFeatures(project: ProjectModel): FeatureUsage[] {
	const requested = new Map<string, Requested>();
	const evidence = new Map<string, FeatureEvidence[]>();
	const used = new Set<string>();

	const addEvidence = (
		id: string,
		file: FileModel,
		node: { start?: number | null; end?: number | null },
		text?: string,
	) => {
		const list = evidence.get(id) ?? [];
		const item = {
			file: file.path,
			line: file.lineOf(node.start ?? 0),
			text: text ?? excerpt(file, node),
		};
		if (!list.some((other) => other.file === item.file && other.line === item.line))
			list.push(item);
		evidence.set(id, list);
	};
	const request = (id: string, level: Requested, file: FileModel, node: Node) => {
		const current = requested.get(id);
		if (!current || REQUEST_RANK[level] > REQUEST_RANK[current]) requested.set(id, level);
		addEvidence(id, file, node);
	};
	const use = (
		id: string,
		file: FileModel,
		node: { start?: number | null; end?: number | null },
		text?: string,
	) => {
		used.add(id);
		addEvidence(id, file, node, text);
	};

	// セッションの種類と、開始時に要求している機能
	for (const entry of project.entries) {
		for (const mode of entry.modes) {
			if (mode !== "unknown") use(mode, entry.file, entry.call);
		}
		for (const feature of entry.init.required) request(feature, "required", entry.file, entry.call);
		for (const feature of entry.init.optional) request(feature, "optional", entry.file, entry.call);
		if (entry.kind === "VRButton" || entry.kind === "XRButton") {
			for (const feature of ["local-floor", "bounded-floor", "layers"])
				request(feature, "default", entry.file, entry.call);
		}
		if (entry.kind === "ARButton") {
			// ARButton は参照空間を local に切り替え、domOverlay の指定がなければ自分で用意する
			use("local", entry.file, entry.call);
			const custom = entry.init.object ? objectProperty(entry.init.object, "domOverlay") : null;
			if (!custom) request("dom-overlay", "default", entry.file, entry.call);
		}
	}

	// 参照空間
	const buttonEntry = project.entries.find(
		(entry) => entry.kind === "VRButton" || entry.kind === "XRButton",
	);
	const usesThreeSession =
		project.xrEnabled || project.setSessionCalls.length > 0 || buttonEntry !== undefined;
	const explicitSpaces = new Set<string>();
	for (const file of project.files) {
		for (const call of file.methodCalls("setReferenceSpaceType", "requestReferenceSpace")) {
			const type = stringValue((call.arguments as Node[])[0]);
			if (type === null || !FEATURE_BY_ID.has(type)) continue;
			explicitSpaces.add(type);
			use(type, file, call);
		}
	}
	const onlyAr =
		project.entries.length > 0 && project.entries.every((entry) => entry.kind === "ARButton");
	if (
		usesThreeSession &&
		!onlyAr &&
		project.referenceSpaceTypes.has("local-floor") &&
		!explicitSpaces.has("local-floor")
	) {
		const site =
			project.xrEnabledSites[0] ??
			project.setSessionCalls[0] ??
			(buttonEntry ? { file: buttonEntry.file, node: buttonEntry.call } : undefined);
		if (site) use("local-floor", site.file, site.node, "Three.js default: local-floor");
	}

	// APIの利用
	for (const file of project.files) {
		for (const signal of API_SIGNALS) {
			if (signal.methods) {
				for (const call of file.methodCalls(...signal.methods)) use(signal.id, file, call);
			}
			if (signal.members) {
				const names = new Set(signal.members);
				for (const node of [
					...file.nodes("MemberExpression"),
					...file.nodes("OptionalMemberExpression"),
				]) {
					const property = node.property;
					if (!node.computed && property.type === "Identifier" && names.has(property.name))
						use(signal.id, file, node);
				}
				for (const node of file.nodes("ObjectProperty")) {
					const key = node.key;
					if (!node.computed && key.type === "Identifier" && names.has(key.name))
						use(signal.id, file, node);
				}
			}
			if (signal.classes) {
				const names = new Set(signal.classes);
				for (const node of file.nodes("NewExpression")) {
					const name = pathOf(node.callee);
					if (name !== null && names.has(name)) use(signal.id, file, node);
				}
			}
			if (signal.imports) {
				for (const binding of file.imports.values()) {
					if (signal.imports.includes(binding.imported)) use(signal.id, file, binding.node);
				}
			}
		}
	}

	// 描画の設定
	const cautions = new Set<string>();
	for (const file of project.files) {
		for (const binding of file.imports.values()) {
			const isComposer =
				(binding.imported === "EffectComposer" && isThreeSource(binding.source)) ||
				binding.source === "postprocessing";
			if (isComposer) {
				use("postprocessing", file, binding.node);
				cautions.add("postprocessing");
			} else if (
				isThreeSource(binding.source) &&
				/postprocessing\//.test(binding.source) &&
				/Pass$/.test(binding.imported)
			) {
				use("postprocessing", file, binding.node, binding.imported);
			}
		}
		for (const node of file.nodes("NewExpression")) {
			const name = file.className(node);
			if (name === null) continue;
			if (name === "EffectComposer") {
				use("postprocessing", file, node);
				cautions.add("postprocessing");
			} else if (/^(WebGL|WebGPU)Renderer$/.test(name)) {
				const options = unwrap((node.arguments as Node[])[0]);
				if (
					options?.type === "ObjectExpression" &&
					ProjectModel.readBoolean(options, "antialias") === true
				) {
					use("antialias", file, node);
				}
			}
		}
		for (const call of file.methodCalls("setFoveation")) {
			if (numberValue((call.arguments as Node[])[0]) !== 0) use("foveation", file, call);
		}
		for (const node of file.nodes("AssignmentExpression")) {
			const path = pathOf(node.left);
			if (path === null || booleanValue(node.right) === false) continue;
			if (/\.shadowMap\.enabled$/.test(path) || /\.castShadow$/.test(path))
				use("shadows", file, node);
		}
	}

	return FEATURES.map((feature) => {
		const level = requested.get(feature.id);
		const isUsed = used.has(feature.id);
		let state: FeatureState = "unused";
		if (level) state = level;
		else if (cautions.has(feature.id)) state = "caution";
		else if (isUsed) state = feature.needsRequest ? "unrequested" : "active";
		// 参照空間は、要求だけでなく実際に選ばれているかで「使用中」を決める
		if (feature.group === "space" && isUsed && level)
			state = level === "required" ? "required" : "active";
		return {
			id: feature.id,
			state,
			used: isUsed,
			evidence: (evidence.get(feature.id) ?? []).slice(0, 4),
		};
	});
}

/** 利用中として見せる機能（要求だけされて使われていない既定の機能は含めない）。 */
export function isInUse(usage: FeatureUsage): boolean {
	if (usage.state === "unused") return false;
	if (usage.state === "default") return usage.used;
	return true;
}
