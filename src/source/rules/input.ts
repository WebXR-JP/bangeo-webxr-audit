import { l } from "../../core/i18n.js";
import {
	type CallLike,
	isCall,
	lastSegment,
	loosePathOf,
	methodCall,
	type Node,
	pathOf,
	stringValue,
} from "../ast.js";
import { addOptionalFeature } from "../edits.js";
import { type FileModel, isThreeSource } from "../file-model.js";
import type { ProjectModel, Site } from "../project-model.js";
import { defineRule, type SourceRule } from "../rule.js";

const XR_INPUT_EVENTS = new Set([
	"select",
	"selectstart",
	"selectend",
	"squeeze",
	"squeezestart",
	"squeezeend",
	"inputsourceschange",
]);
const XR_INPUT_HELPERS = new Set([
	"XRControllerModelFactory",
	"XRHandModelFactory",
	"OculusHandModel",
	"OculusHandPointerModel",
	"XRHandMeshModel",
	"XRHandPrimitiveModel",
	"InteractiveGroup",
]);
const CONTROLLER_MODELS = new Set(["XRControllerModelFactory"]);
const HAND_MODELS = new Set([
	"XRHandModelFactory",
	"OculusHandModel",
	"OculusHandPointerModel",
	"XRHandMeshModel",
	"XRHandPrimitiveModel",
]);
const DESKTOP_CONTROLS = new Set([
	"DragControls",
	"TransformControls",
	"PointerLockControls",
	"FlyControls",
	"FirstPersonControls",
]);
const KEYBOARD_EVENTS = new Set(["keydown", "keyup", "keypress"]);

function sitesOf(project: ProjectModel, ...methods: string[]): Site<CallLike>[] {
	const out: Site<CallLike>[] = [];
	for (const file of project.files) {
		for (const call of file.methodCalls(...methods)) out.push({ file, node: call });
	}
	return out;
}

function importsAny(project: ProjectModel, names: Set<string>): boolean {
	for (const file of project.files) {
		for (const binding of file.imports.values()) {
			if (names.has(binding.imported)) return true;
		}
		// グローバルの THREE.XRControllerModelFactory など
		for (const node of file.nodes("NewExpression")) {
			const name = file.className(node);
			if (name !== null && names.has(name)) return true;
		}
	}
	return false;
}

function isDomTarget(path: string | null): boolean {
	if (path === null) return false;
	return path === "window" || path === "document" || /(^|\.)(domElement|body|canvas)$/.test(path);
}

/** XRのコントローラーやハンド入力を扱うコードがあるか。 */
function hasXrInput(project: ProjectModel): boolean {
	if (sitesOf(project, "getController", "getControllerGrip", "getHand").length > 0) return true;
	if (importsAny(project, XR_INPUT_HELPERS)) return true;
	if (
		project.files.some((file) =>
			file.usesModule((source) => /^(@pmndrs\/xr|@react-three\/xr|@iwsdk\/)/.test(source)),
		)
	) {
		return true;
	}
	for (const file of project.files) {
		for (const node of file.nodes("MemberExpression")) {
			if (pathOf(node)?.endsWith(".inputSources")) return true;
		}
		for (const call of file.methodCalls("addEventListener")) {
			const type = stringValue((call.arguments as Node[])[0]);
			if (type === null || !XR_INPUT_EVENTS.has(type)) continue;
			if (!isDomTarget(pathOf(methodCall(call)?.object))) return true;
		}
	}
	return false;
}

interface DesktopInput {
	file: FileModel;
	node: Node;
	what: string;
}

function desktopInput(project: ProjectModel): DesktopInput[] {
	const out: DesktopInput[] = [];
	for (const file of project.files) {
		for (const call of file.methodCalls("setFromCamera")) {
			const pointer = (call.arguments as Node[])[0];
			// 画面中央（視線）からのレイはXRでも使える
			if (
				pointer &&
				/Vector2\(\s*(0\s*,\s*0\s*)?\)|\{\s*x:\s*0\s*,\s*y:\s*0\s*\}/.test(file.textOf(pointer))
			)
				continue;
			out.push({ file, node: call, what: "raycaster.setFromCamera()" });
		}
		for (const call of file.methodCalls("addEventListener")) {
			const type = stringValue((call.arguments as Node[])[0]);
			if (type !== null && KEYBOARD_EVENTS.has(type))
				out.push({ file, node: call, what: `"${type}"` });
		}
		for (const binding of file.imports.values()) {
			if (DESKTOP_CONTROLS.has(binding.imported) && isThreeSource(binding.source)) {
				out.push({ file, node: binding.node, what: binding.imported });
			}
		}
	}
	return out;
}

// ---- input/desktop-only-input ----

const desktopOnlyInput = defineRule(
	{
		id: "input/desktop-only-input",
		category: "input",
		severity: "warning",
		title: l("VR中に使える入力手段がある", "The experience has input that works in VR"),
		description: l(
			"マウスやキーボードの入力は、ヘッドセットをかぶった状態では使えません。没入型VRで操作できるようにするには、XRコントローラーかハンドトラッキングの入力を扱う必要があります。",
			"Mouse and keyboard input is unavailable while wearing a headset. To be usable in immersive VR, the experience must handle XR controller or hand-tracking input.",
		),
	},
	({ project, report }) => {
		if (!project.usesXr)
			return l("WebXRを使うコードが見つかりません。", "No WebXR usage was found.");
		if (!project.offersVR)
			return l("没入型VRのセッションを開始していません。", "No immersive VR session is offered.");
		const desktop = desktopInput(project);
		const first = desktop[0];
		if (!first) return undefined;
		if (hasXrInput(project)) return undefined;
		const kinds = [...new Set(desktop.map((item) => item.what))].slice(0, 4).join(", ");
		report({
			file: first.file,
			node: first.node,
			message: l(
				`マウス・キーボード向けの入力（${kinds}）はありますが、XRコントローラーやハンドの入力を扱うコードが見つかりません。VR中は操作できません。`,
				`Mouse and keyboard input is handled (${kinds}), but no XR controller or hand input was found. The experience cannot be operated in VR.`,
			),
			hint: l(
				'renderer.xr.getController(0) を取得し、"selectstart" などのイベントで同じ操作を行えるようにしてください。',
				'Get renderer.xr.getController(0) and drive the same actions from events such as "selectstart".',
			),
		});
		return undefined;
	},
);

// ---- input/controller-not-visible ----

const controllerNotVisible = defineRule(
	{
		id: "input/controller-not-visible",
		category: "input",
		severity: "warning",
		title: l(
			"コントローラーが見える形で表示されている",
			"Controllers have a visible representation",
		),
		description: l(
			"renderer.xr.getController() が返すのは空のGroupです。モデルやレイを子に追加しないと、VR中に自分のコントローラーの位置や向きが分かりません。",
			"renderer.xr.getController() returns an empty Group. Without a model or a ray added to it, users cannot see where their controllers are or where they point.",
		),
	},
	({ project, report }) => {
		const controllers = sitesOf(project, "getController");
		const first = controllers[0];
		if (!first) {
			return l(
				"renderer.xr.getController() を使っていません。",
				"renderer.xr.getController() is not used.",
			);
		}
		const grips = sitesOf(project, "getControllerGrip");
		if (grips.length > 0 && importsAny(project, CONTROLLER_MODELS)) return undefined;
		if (importsAny(project, HAND_MODELS)) return undefined;

		for (const file of project.files) {
			const inputPaths = file.pathsAssigned((value) => {
				if (!isCall(value)) return false;
				const name = methodCall(value)?.name;
				return name === "getController" || name === "getControllerGrip" || name === "getHand";
			});
			for (const call of file.methodCalls("add", "attach")) {
				const object = methodCall(call)?.object;
				const exact = pathOf(object);
				if (exact !== null && inputPaths.has(exact)) return undefined;
				const loose = loosePathOf(object);
				if (loose !== null && /controller|grip|hand/i.test(lastSegment(loose))) return undefined;
			}
			// 接続時に見た目を組み立てる書き方（公式サンプルの形）
			for (const call of file.methodCalls("addEventListener")) {
				if (stringValue((call.arguments as Node[])[0]) === "connected") return undefined;
			}
		}

		report({
			file: first.file,
			node: first.node,
			message: l(
				"コントローラーを取得していますが、モデルやレイなどの見た目を追加するコードが見つかりません。VR中にコントローラーが見えません。",
				"Controllers are fetched, but no code adds a model or a ray to them. They will be invisible in VR.",
			),
			hint: l(
				"renderer.xr.getControllerGrip(i) に XRControllerModelFactory のモデルを追加するか、コントローラーにレイ（Line）を追加してください。",
				"Add an XRControllerModelFactory model to renderer.xr.getControllerGrip(i), or add a ray (Line) to the controller.",
			),
		});
		return undefined;
	},
);

// ---- input/hand-tracking-feature ----

const handTrackingFeature = defineRule(
	{
		id: "input/hand-tracking-feature",
		category: "input",
		severity: "warning",
		title: l(
			"ハンドトラッキングをセッション開始時に要求している",
			"Hand tracking is requested when the session starts",
		),
		description: l(
			'renderer.xr.getHand() で手を扱うには、セッション開始時に "hand-tracking" を要求する必要があります。現在のThree.jsのVRButtonとXRButtonは既定では要求しないため、指定がないと手は表示されません。',
			'Using renderer.xr.getHand() requires the "hand-tracking" feature to be requested when the session starts. The current Three.js VRButton and XRButton do not request it by default, so hands never appear unless it is specified.',
		),
	},
	({ project, report }) => {
		const hands = sitesOf(project, "getHand");
		if (hands.length === 0)
			return l("renderer.xr.getHand() を使っていません。", "renderer.xr.getHand() is not used.");
		if (project.entries.length === 0) {
			return l(
				"セッションを開始する箇所を特定できません。",
				"The place where the session starts could not be identified.",
			);
		}
		for (const entry of project.entries) {
			if (!entry.init.known) continue;
			if (
				entry.init.required.includes("hand-tracking") ||
				entry.init.optional.includes("hand-tracking")
			)
				continue;
			const isButton = entry.kind === "VRButton" || entry.kind === "XRButton";
			if (isButton && project.environment.vrButtonRequestsHandTracking === true) continue;
			const edits = addOptionalFeature(
				entry.file,
				entry.call,
				1,
				"hand-tracking",
				entry.init.object,
			);
			report({
				file: entry.file,
				node: entry.call,
				message: l(
					'renderer.xr.getHand() を使っていますが、セッション開始時に "hand-tracking" を要求していません。手は表示されません。',
					'renderer.xr.getHand() is used, but "hand-tracking" is not requested when the session starts. Hands will not appear.',
				),
				hint: l(
					'セッション初期化オプションの optionalFeatures に "hand-tracking" を追加してください。',
					'Add "hand-tracking" to optionalFeatures in the session init options.',
				),
				fix: edits
					? {
							description: l(
								'optionalFeatures に "hand-tracking" を追加する',
								'Add "hand-tracking" to optionalFeatures',
							),
							edits,
						}
					: null,
			});
		}
		return undefined;
	},
);

// ---- input/navigator-gamepads ----

const navigatorGamepads = defineRule(
	{
		id: "input/navigator-gamepads",
		category: "input",
		severity: "warning",
		title: l(
			"XRコントローラーの入力をXRInputSourceから読んでいる",
			"XR controller input is read from XRInputSource",
		),
		description: l(
			"XRコントローラーのスティックやボタンは navigator.getGamepads() には現れません。XRInputSource の gamepad プロパティから読む必要があります。",
			"Thumbsticks and buttons of XR controllers do not show up in navigator.getGamepads(). They must be read from the gamepad property of an XRInputSource.",
		),
	},
	({ project, report }) => {
		if (!project.usesXr)
			return l("WebXRを使うコードが見つかりません。", "No WebXR usage was found.");
		const sites: Site<CallLike>[] = [];
		for (const file of project.files) {
			for (const call of file.methodCalls("getGamepads")) sites.push({ file, node: call });
		}
		const first = sites[0];
		if (!first)
			return l(
				"navigator.getGamepads() を使っていません。",
				"navigator.getGamepads() is not used.",
			);
		for (const file of project.files) {
			for (const node of file.nodes("MemberExpression")) {
				const property = node.property;
				if (!node.computed && property.type === "Identifier" && property.name === "gamepad")
					return undefined;
			}
		}
		report({
			file: first.file,
			node: first.node,
			message: l(
				"navigator.getGamepads() で入力を読んでいますが、XRInputSource の gamepad を読むコードが見つかりません。XRコントローラーの入力は取得できません。",
				"Input is read with navigator.getGamepads(), but nothing reads the gamepad of an XRInputSource. XR controller input will not be received.",
			),
			hint: l(
				"renderer.xr.getSession().inputSources を走査し、各 inputSource.gamepad の axes と buttons を読んでください。",
				"Iterate renderer.xr.getSession().inputSources and read axes and buttons from each inputSource.gamepad.",
			),
		});
		return undefined;
	},
);

export const inputRules: SourceRule[] = [
	desktopOnlyInput,
	controllerNotVisible,
	handTrackingFeature,
	navigatorGamepads,
];
