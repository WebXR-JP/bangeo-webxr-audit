import { l } from "../../core/i18n.js";
import {
	booleanValue,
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
import { CUSTOM_INPUT_VISUAL_NAMES, isDreiSource, XR_INPUT_NAMES } from "../r3f.js";
import { defineRule, type SourceRule, type SourceRuleContext } from "../rule.js";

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
/** @react-three/drei のコントロールのうち、マウスやキーボードがないと操作できないもの。 */
const DREI_DESKTOP_CONTROLS = new Set([
	"PointerLockControls",
	"FlyControls",
	"FirstPersonControls",
	"DragControls",
	"TransformControls",
	"PivotControls",
	"PresentationControls",
	"KeyboardControls",
	"ScrollControls",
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
	if (project.files.some((file) => file.usesModule((source) => /^@iwsdk\//.test(source)))) {
		return true;
	}
	// @pmndrs/xr を素のThree.jsで使う構成（コントローラーと手のポインターをライブラリが用意する）
	if (
		!project.r3f.usesReactXr &&
		project.files.some((file) => file.usesModule((source) => /^@pmndrs\/xr/.test(source)))
	) {
		return true;
	}
	if (hasReactXrInput(project)) return true;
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

/** @react-three/xr で、XRのコントローラーや手から操作できるコードがあるか。 */
function hasReactXrInput(project: ProjectModel): boolean {
	const r3f = project.r3f;
	if (!r3f.usesReactXr) return false;
	if (r3f.importsFromXr(XR_INPUT_NAMES)) return true;
	// v6では、メッシュの onClick などのポインターイベントがコントローラーと手からも届く
	if (r3f.api !== "v5" && r3f.providers.length > 0 && r3f.pointerHandlerSites.length > 0) {
		return true;
	}
	// 3DのUIと掴んで動かす操作を、XRのポインターに対応した形で提供するパッケージ
	return project.files.some((file) =>
		file.usesModule((source) => /^@react-three\/(uikit|handle)($|\/)/.test(source)),
	);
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
			const fromThree = isThreeSource(binding.source) || binding.source === "three-stdlib";
			if (DESKTOP_CONTROLS.has(binding.imported) && fromThree) {
				out.push({ file, node: binding.node, what: binding.imported });
			} else if (DREI_DESKTOP_CONTROLS.has(binding.imported) && isDreiSource(binding.source)) {
				out.push({ file, node: binding.node, what: `<${binding.imported}>` });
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
		r3f: {
			description: l(
				"マウスやキーボードの入力は、ヘッドセットをかぶった状態では使えません。@react-three/xr v6 では、メッシュの onClick などのポインターイベントがコントローラーと手からもそのまま届きます。移動やキー操作に頼る部分は、XR用の入力を別に用意する必要があります。",
				"Mouse and keyboard input is unavailable while wearing a headset. With @react-three/xr v6, pointer events such as onClick on meshes also arrive from controllers and hands. Anything that relies on movement keys or the keyboard needs a separate XR input.",
			),
		},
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
			hint: !project.r3f.usesReactXr
				? l(
						'renderer.xr.getController(0) を取得し、"selectstart" などのイベントで同じ操作を行えるようにしてください。',
						'Get renderer.xr.getController(0) and drive the same actions from events such as "selectstart".',
					)
				: project.r3f.api === "v5"
					? l(
							"操作したいオブジェクトを <Interactive onSelect={...}> で囲むと、コントローラーのレイで選択できます。移動には <TeleportationPlane> を使えます。",
							"Wrap interactive objects in <Interactive onSelect={...}> so they can be selected with the controller ray. <TeleportationPlane> provides movement.",
						)
					: l(
							"操作したいメッシュに onClick などのポインターイベントを付けると、コントローラーと手からも操作できます。移動には useXRControllerLocomotion や <TeleportTarget> を使えます。",
							"Give interactive meshes pointer events such as onClick; they also work from controllers and hands. useXRControllerLocomotion and <TeleportTarget> provide movement.",
						),
		});
		return undefined;
	},
);

// ---- @react-three/xr のコントローラーと手の表示 ----

function checkReactXrInputVisuals({ project, report }: SourceRuleContext): void {
	const r3f = project.r3f;
	const custom = r3f.importsFromXr(CUSTOM_INPUT_VISUAL_NAMES);
	if (r3f.api === "v5") {
		const provider = r3f.providers[0];
		if (!provider || custom) return;
		if (r3f.elementsFromXr(new Set(["Controllers"])).length > 0) return;
		report({
			file: provider.file,
			node: provider.element.openingElement,
			message: l(
				"<XR> の中に <Controllers /> がありません。@react-three/xr v5 は、これを置かないとコントローラーのモデルとレイを表示しないため、VR中に自分のコントローラーが見えません。",
				"There is no <Controllers /> inside <XR>. @react-three/xr v5 does not show controller models or rays without it, so users cannot see their controllers in VR.",
			),
			hint: l(
				"<XR> の子に <Controllers /> を追加してください。手も表示するなら <Hands /> も追加します。",
				"Add <Controllers /> as a child of <XR>. Add <Hands /> as well to show hands.",
			),
		});
		return;
	}
	for (const store of r3f.stores) {
		if (custom) break;
		if (booleanValue(store.option("controller")) === false) {
			report({
				file: store.file,
				node: store.optionSite("controller"),
				message: l(
					"createXRStore の controller: false で、コントローラーのモデルとレイの表示を無効にしています。かわりに描くコードも見つからないため、VR中に自分のコントローラーの位置や向きが分かりません。",
					"controller: false in createXRStore turns off the controller models and rays. No code that draws them instead was found, so users cannot see where their controllers are or where they point.",
				),
				hint: l(
					'controller: false を外すと、既定のモデルとレイが表示されます。自分で描く場合は useXRInputSourceState("controller", "right") と <XRSpace> を使います。',
					'Remove controller: false to get the default models and rays. To draw your own, use useXRInputSourceState("controller", "right") with <XRSpace>.',
				),
			});
		}
		if (booleanValue(store.option("hand")) === false) {
			report({
				file: store.file,
				node: store.optionSite("hand"),
				severity: "info",
				message: l(
					"createXRStore の hand: false で、手の表示を無効にしています。コントローラーを置いて手で操作するとき、自分の手が見えません。",
					"hand: false in createXRStore turns off the hand models. Users who put the controllers down and use their hands will not see them.",
				),
				hint: l(
					"ハンドトラッキングでも使える体験にするなら hand: false を外してください。既定の手のモデルとポインターが表示されます。",
					"Remove hand: false if the experience should work with hand tracking. The default hand models and pointers are shown.",
				),
			});
		}
	}
}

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
		r3f: {
			description: l(
				"@react-three/xr v6 は、既定でコントローラーと手のモデル、レイを表示します。createXRStore の controller: false でこれを無効にしたり、v5で <Controllers /> を置き忘れたりすると、VR中に自分のコントローラーの位置や向きが分かりません。",
				"@react-three/xr v6 shows controller and hand models with rays by default. Turning them off with controller: false in createXRStore, or forgetting <Controllers /> in v5, leaves users unable to see where their controllers are or where they point.",
			),
		},
	},
	(context) => {
		const { project, report } = context;
		const controllers = sitesOf(project, "getController");
		const first = controllers[0];
		const usesReactXr = project.r3f.providers.length > 0 || project.r3f.stores.length > 0;
		if (!first && !usesReactXr) {
			return project.usesR3F
				? l(
						"@react-three/xr の <XR> も createXRStore も使っていません。",
						"Neither <XR> nor createXRStore from @react-three/xr is used.",
					)
				: l(
						"renderer.xr.getController() を使っていません。",
						"renderer.xr.getController() is not used.",
					);
		}
		if (usesReactXr) checkReactXrInputVisuals(context);
		if (!first) return undefined;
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
		r3f: {
			description: l(
				'手のモデルや関節を扱うには、セッション開始時に "hand-tracking" を要求する必要があります。@react-three/xr v6 は既定で要求しますが、handTracking: false や customSessionInit で外すと手は検出されません。v5では、ボタンに sessionInit を渡すと既定の機能リストが置き換わります。',
				'Hand models and joints need the "hand-tracking" feature to be requested when the session starts. @react-three/xr v6 requests it by default, but handTracking: false or a customSessionInit without it means hands are never detected. In v5, passing sessionInit to a button replaces the default feature list.',
			),
		},
	},
	({ project, report }) => {
		const r3f = project.r3f;
		const hands = sitesOf(project, "getHand");
		const reactHands = r3f.usesReactXr ? r3f.handApiSites : [];
		if (hands.length === 0 && reactHands.length === 0) {
			return project.usesR3F
				? l(
						"手を扱うコード（手のモデル、関節、<Hands /> など）が見つかりません。",
						"No code that uses hands was found (hand models, joints, <Hands /> and so on).",
					)
				: l("renderer.xr.getHand() を使っていません。", "renderer.xr.getHand() is not used.");
		}

		// @react-three/xr
		let checkedReactXr = false;
		if (reactHands.length > 0 && r3f.api === "v5") {
			for (const entry of r3f.entries) {
				if (entry.modes.includes("inline")) continue;
				checkedReactXr = true;
				let requested: boolean;
				if (entry.init) {
					if (!entry.init.known) continue;
					requested =
						entry.init.required.includes("hand-tracking") ||
						entry.init.optional.includes("hand-tracking");
				} else {
					// 既定の機能リストに hand-tracking を含むのは VRButton だけ
					requested = entry.kind === "VRButton";
				}
				if (requested) continue;
				report({
					file: entry.file,
					node: isCall(entry.node)
						? entry.node
						: entry.node.type === "JSXElement"
							? entry.node.openingElement
							: entry.node,
					message: entry.init
						? l(
								'<Hands /> を使っていますが、セッション開始時に渡している sessionInit に "hand-tracking" が含まれていません。sessionInit を渡すと既定の機能リストは置き換わるため、手は表示されません。',
								'<Hands /> is used, but the sessionInit passed when starting the session does not include "hand-tracking". Passing sessionInit replaces the default feature list, so hands will not appear.',
							)
						: l(
								`<Hands /> を使っていますが、${entry.kind} は既定では "hand-tracking" を要求しません。手は表示されません。`,
								`<Hands /> is used, but ${entry.kind} does not request "hand-tracking" by default. Hands will not appear.`,
							),
					hint: l(
						'sessionInit の optionalFeatures に "hand-tracking" を追加してください。',
						'Add "hand-tracking" to optionalFeatures of sessionInit.',
					),
				});
			}
		} else if (reactHands.length > 0) {
			for (const store of r3f.stores) {
				const request = store.request;
				checkedReactXr = true;
				if (!request.known || request.features.has("hand-tracking")) continue;
				report({
					file: store.file,
					node: store.optionSite(request.custom ? "customSessionInit" : "handTracking"),
					message: request.custom
						? l(
								'手を扱うコードがありますが、customSessionInit に "hand-tracking" が含まれていません。手は検出されません。',
								'The code uses hands, but customSessionInit does not include "hand-tracking". Hands will not be detected.',
							)
						: l(
								'手を扱うコードがありますが、createXRStore の handTracking: false で "hand-tracking" の要求を外しています。手は検出されません。',
								'The code uses hands, but handTracking: false in createXRStore drops the "hand-tracking" request. Hands will not be detected.',
							),
					hint: request.custom
						? l(
								'customSessionInit の optionalFeatures に "hand-tracking" を追加してください。',
								'Add "hand-tracking" to optionalFeatures of customSessionInit.',
							)
						: l(
								"handTracking: false を外してください。@react-three/xr v6 は既定で要求します。",
								"Remove handTracking: false. @react-three/xr v6 requests it by default.",
							),
				});
			}
		}

		if (hands.length === 0) return undefined;
		if (project.entries.length === 0) {
			if (checkedReactXr) return undefined;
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
