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
import { jsxAttribute, jsxAttributes, jsxBoolean, jsxDescendants } from "../source/jsx.js";
import { ProjectModel } from "../source/project-model.js";
import { isReactPostprocessingSource, isReactXrSource } from "../source/r3f.js";
import { FEATURE_BY_ID, FEATURES } from "./catalog.js";

/**
 * - active: 使っている（機能の要求が不要なもの）
 * - required: requiredFeatures で要求している
 * - optional: optionalFeatures で要求している
 * - default: Three.jsのボタンや @react-three/xr が既定で要求している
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

/** @react-three/xr から取り込む名前と、それが示す機能の対応。 */
const REACT_XR_SIGNALS: Array<{ id: string; names: string[] }> = [
	{
		id: "controllers",
		names: [
			"Controllers",
			"useController",
			"useXRControllerLocomotion",
			"useXRControllerButtonEvent",
			"useXRControllerState",
			"XRControllerModel",
			"DefaultXRController",
		],
	},
	{
		id: "hit-test",
		names: [
			"useXRHitTest",
			"XRHitTest",
			"useXRHitTestSource",
			"useXRRequestHitTest",
			"createXRHitTestSource",
			"requestXRHitTest",
			"useHitTest",
		],
	},
	{
		id: "anchors",
		names: [
			"useXRAnchor",
			"useRequestXRAnchor",
			"requestXRAnchor",
			"useRequestXRPersistentAnchor",
			"useLoadXRPersistentAnchor",
		],
	},
	{
		id: "plane-detection",
		names: ["useXRPlanes", "XRPlaneModel", "useXRPlaneGeometry", "useInitRoomCapture"],
	},
	{ id: "mesh-detection", names: ["useXRMeshes", "XRMeshModel", "useXRMeshGeometry"] },
	{ id: "dom-overlay", names: ["XRDomOverlay"] },
	{ id: "layers", names: ["XRLayer"] },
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
					// `depthSensing: false` のように、機能を外す指定は利用に数えない
					if (booleanValue(node.value) === false) continue;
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

	// ---- React Three Fiber と @react-three/xr ----
	const r3f = project.r3f;
	for (const entry of r3f.entries) {
		for (const mode of entry.modes) {
			if (mode !== "unknown") use(mode, entry.file, entry.node);
		}
		if (entry.init) {
			for (const feature of entry.init.required)
				request(feature, "required", entry.file, entry.node);
			for (const feature of entry.init.optional)
				request(feature, "optional", entry.file, entry.node);
		} else if (r3f.api === "v5") {
			// v5のボタンが sessionInit の指定なしで要求する機能
			const defaults =
				entry.kind === "VRButton"
					? ["local-floor", "bounded-floor", "hand-tracking", "layers"]
					: entry.kind === "ARButton"
						? ["hit-test", "dom-overlay"]
						: [];
			for (const feature of defaults) request(feature, "default", entry.file, entry.node);
		}
	}
	// v6: セッション開始時の要求は createXRStore のオプションで決まる
	for (const store of r3f.stores) {
		for (const [feature, requested] of store.request.features) {
			request(feature, requested.byDefault ? "default" : requested.level, store.file, store.call);
		}
	}
	const provider = r3f.providers[0];
	if (provider) {
		const site = provider.element.openingElement;
		if (r3f.api === "v5") {
			const space = stringValue(jsxAttribute(provider.element, "referenceSpace")?.value);
			if (space !== null && FEATURE_BY_ID.has(space)) {
				request(space, "optional", provider.file, site);
				use(space, provider.file, site);
			} else if (!jsxAttribute(provider.element, "referenceSpace")) {
				request("local-floor", "default", provider.file, site);
				use("local-floor", provider.file, site, "@react-three/xr default: local-floor");
			}
		} else {
			// v6は bounded: true のときだけ bounded-floor、それ以外は local-floor を基準にする
			const bounded = r3f.stores.some((store) => booleanValue(store.option("bounded")) === true);
			use(
				bounded ? "bounded-floor" : "local-floor",
				provider.file,
				site,
				`@react-three/xr: ${bounded ? "bounded-floor" : "local-floor"}`,
			);
			// v6はコントローラーと手を既定で表示し、ポインターとして使えるようにする
			const stores = r3f.stores;
			const disabled = (name: string) =>
				stores.length > 0 && stores.every((store) => booleanValue(store.option(name)) === false);
			if (!disabled("controller")) {
				use("controllers", provider.file, site, "@react-three/xr default: controllers");
			}
			const requestsHands =
				stores.length === 0 || stores.some((store) => store.request.features.has("hand-tracking"));
			if (requestsHands && !disabled("hand")) {
				use("hand-tracking", provider.file, site, "@react-three/xr default: hands");
			}
		}
	}
	for (const site of r3f.handApiSites) use("hand-tracking", site.file, site.node);
	for (const signal of REACT_XR_SIGNALS) {
		for (const site of r3f.importSites(isReactXrSource, new Set(signal.names))) {
			use(signal.id, site.file, site.node, site.name);
		}
	}
	for (const file of project.files) {
		const controllerCalls = file.callsTo((name) => name === "useXRInputSourceState");
		for (const call of controllerCalls) {
			if (stringValue((call.arguments as Node[])[0]) === "controller")
				use("controllers", file, call);
		}
	}

	// 描画の設定
	const cautions = new Set<string>();
	for (const { file, element } of r3f.canvases) {
		const site = element.openingElement;
		if (r3f.canvasAntialias(element) === true) {
			const explicit = jsxAttribute(element, "gl");
			use(
				"antialias",
				file,
				explicit?.node ?? site,
				explicit ? undefined : "React Three Fiber default: antialias: true",
			);
		}
		if (jsxAttribute(element, "shadows") && jsxBoolean(element, "shadows") !== false) {
			use("shadows", file, site);
		}
	}
	for (const store of r3f.stores) {
		const value = store.option("foveation");
		if (value && numberValue(value) !== 0)
			use("foveation", store.file, store.optionSite("foveation"));
	}
	if (r3f.api === "v5") {
		for (const item of r3f.providers) {
			const attribute = jsxAttribute(item.element, "foveation");
			if (attribute && numberValue(attribute.value) !== 0)
				use("foveation", item.file, attribute.node);
		}
	}
	for (const file of project.files) {
		for (const element of file.nodes("JSXElement")) {
			const component = file.componentOf(element);
			if (
				component.name === "EffectComposer" &&
				component.source !== null &&
				isReactPostprocessingSource(component.source)
			) {
				use("postprocessing", file, element.openingElement);
				cautions.add("postprocessing");
				for (const child of jsxDescendants(element)) {
					const effect = file.componentOf(child);
					if (effect.source !== null && isReactPostprocessingSource(effect.source)) {
						use("postprocessing", file, child.openingElement, `<${effect.name}>`);
					}
				}
			}
			const castShadow = jsxAttributes(element).find(
				(attribute) => attribute.name === "castShadow",
			);
			if (castShadow && booleanValue(castShadow.value) !== false) {
				use("shadows", file, element.openingElement);
			}
		}
	}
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
