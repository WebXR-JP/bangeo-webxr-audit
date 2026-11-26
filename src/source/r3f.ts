/**
 * React Three Fiber（@react-three/fiber）と @react-three/xr の使い方を読み取る。
 *
 * 根拠にした実装（2026年11月17日に、インストール済みのパッケージのソースで確認）:
 * - @react-three/fiber 8.18.0 / 9.5.0
 *   セッションの開始と終了に合わせて gl.xr.enabled と gl.xr.setAnimationLoop を自分で切り替える。
 *   frameloop="never" のCanvasは、XRのフレームを描画しない。
 *   既定のレンダラーは antialias: true。既定のカメラは near 0.1 で (0, 0, 5) に置かれる。
 * - @react-three/xr 6.6.29（@pmndrs/xr 6.6.29）
 *   <XR store> がないと store.enterVR() は "not connected to three.js" で失敗する。
 *   セッション中はR3Fのカメラを gl.xr.getCamera() に差し替えるため、Canvasのカメラの near と far は使われない。
 *   既定で local-floor を必須、anchors・hand-tracking・layers・mesh-detection・plane-detection・
 *   dom-overlay・hit-test を任意として要求する。コントローラーと手は既定で表示され、
 *   メッシュの onClick などのポインターイベントはコントローラーと手からも届く。
 * - @react-three/xr 5.7.1
 *   <XR> の foveation の既定は 0（無効）。VRButton の既定の optionalFeatures は
 *   local-floor・bounded-floor・hand-tracking・layers で、sessionInit を渡すと既定は置き換わる。
 *   コントローラーと手は <Controllers /> と <Hands /> を置かないと表示されない。
 */
import type * as t from "@babel/types";
import {
	booleanValue,
	type CallLike,
	type FunctionNode,
	hasSpread,
	isCall,
	isFunction,
	lastSegment,
	methodCall,
	type Node,
	numberValue,
	objectProperty,
	objectPropertyValue,
	pathOf,
	stringValue,
	unwrap,
} from "./ast.js";
import type { FileModel } from "./file-model.js";
import {
	jsxAttribute,
	jsxAttributes,
	jsxBoolean,
	jsxDescendants,
	jsxHasSpread,
	jsxName,
	numberTuple,
} from "./jsx.js";
import type { ProjectModel, SessionInit, SessionMode } from "./project-model.js";

export const isFiberSource = (source: string): boolean =>
	/^@react-three\/(fiber|offscreen)($|\/)/.test(source);
export const isReactXrSource = (source: string): boolean => /^@react-three\/xr($|\/)/.test(source);
export const isPmndrsXrSource = (source: string): boolean => /^@pmndrs\/xr($|\/)/.test(source);
export const isDreiSource = (source: string): boolean => /^@react-three\/drei($|\/)/.test(source);
export const isReactPostprocessingSource = (source: string): boolean =>
	/^@react-three\/postprocessing($|\/)/.test(source);
const isReactThreeSource = (source: string): boolean => /^@react-three\//.test(source);

/** @react-three/xr のAPIの世代。v6で作り直され、書き方が大きく変わった。 */
export type XrApi = "v6" | "v5";

/** v5にしかない名前 */
export const V5_ONLY: ReadonlySet<string> = new Set([
	"Controllers",
	"Hands",
	"Ray",
	"useController",
	"useHitTest",
	"useTeleportation",
	"TeleportationPlane",
	"startSession",
	"stopSession",
	"toggleSession",
]);

/** v6にしかない名前 */
export const V6_ONLY: ReadonlySet<string> = new Set([
	"createXRStore",
	"XROrigin",
	"XRSpace",
	"NotInXR",
	"useXRStore",
	"useXRInputSourceState",
	"useXRInputSourceStates",
	"useXRInputSourceEvent",
	"useXRControllerButtonEvent",
	"useXRControllerLocomotion",
	"TeleportTarget",
	"XRLayer",
	"XRDomOverlay",
	"XRHitTest",
	"useXRHitTest",
	"useXRHitTestSource",
	"useXRRequestHitTest",
	"useXRPlanes",
	"XRPlaneModel",
	"useXRMeshes",
	"XRMeshModel",
	"useXRAnchor",
	"useRequestXRAnchor",
	"IfInSessionMode",
	"ShowIfInSessionMode",
	"PointerEvents",
	"XRControllerModel",
	"XRHandModel",
	"XRHandJoint",
	"DefaultXRController",
	"DefaultXRHand",
	"useXRSessionVisibilityState",
	"useXRSessionModeSupported",
	"useInitRoomCapture",
	"useXRSpace",
]);

/** XRのコントローラーや手の入力を、アプリのコードで扱うためのAPI。 */
export const XR_INPUT_NAMES: ReadonlySet<string> = new Set([
	// v6
	"useXRInputSourceState",
	"useXRInputSourceStates",
	"useXRInputSourceStateContext",
	"useXRInputSourceEvent",
	"useXRControllerButtonEvent",
	"useXRControllerLocomotion",
	"useXRControllerState",
	"useXRHandState",
	"useXRTransientPointerState",
	"useXRGazeState",
	"useXRScreenInputState",
	"TeleportTarget",
	"useRayPointer",
	"useGrabPointer",
	"useTouchPointer",
	// v5（v6にも互換用として残っている）
	"Interactive",
	"RayGrab",
	"useXREvent",
	"useInteraction",
	"useController",
	"useHitTest",
	"TeleportationPlane",
	"useTeleportation",
]);

/** コントローラーや手の見た目を、アプリが自分で描くためのAPI。 */
export const CUSTOM_INPUT_VISUAL_NAMES: ReadonlySet<string> = new Set([
	"useXRInputSourceState",
	"useXRInputSourceStates",
	"useXRInputSourceStateContext",
	"useXRControllerState",
	"useXRHandState",
	"XRSpace",
	"XRControllerModel",
	"XRControllerComponent",
	"XRHandModel",
	"XRHandJoint",
	"DefaultXRController",
	"DefaultXRHand",
	"PointerRayModel",
	"PointerCursorModel",
	"useRayPointer",
	// v5
	"useController",
	"Ray",
]);

/** 手の関節や手のモデルを使うAPI。 */
const HAND_API_NAMES = new Set([
	"useXRHandState",
	"XRHandModel",
	"XRHandJoint",
	"DefaultXRHand",
	"DefaultXRHandTouchPointer",
	"DefaultXRHandGrabPointer",
]);

/** R3Fのポインターイベントのハンドラー。 */
const POINTER_HANDLERS = new Set([
	"onClick",
	"onDoubleClick",
	"onContextMenu",
	"onPointerDown",
	"onPointerUp",
	"onPointerOver",
	"onPointerOut",
	"onPointerEnter",
	"onPointerLeave",
	"onPointerMove",
]);

/** R3Fが3Dオブジェクトとして扱う組み込み要素。 */
export const OBJECT_ELEMENTS: ReadonlySet<string> = new Set([
	"mesh",
	"group",
	"primitive",
	"instancedMesh",
	"skinnedMesh",
	"batchedMesh",
	"points",
	"line",
	"lineSegments",
	"lineLoop",
	"sprite",
	"object3D",
]);

/**
 * XRセッション中かどうかを表す値を読んでいると分かる記述。
 * `isPresenting`、`useXR(...)`、`isInVR` や `vrMode` のようなフラグ名。
 */
const SESSION_FLAG =
	/isPresenting|\buseXR\s*\(|useXRSessionVisibilityState|\.xr\.getSession\s*\(|\b(is|in|isIn)(XR|VR|AR|Xr|Vr|Ar)(Mode|Session|Active)?\b|\b(xr|vr|ar|XR|VR|AR)(Mode|Session|Active)\b|\bisImmersive\b/;
/** `session` という語。認証のセッションなどと紛れるので、XRを扱うファイルの条件式でだけ使う。 */
const SESSION_WORD = /\bsession\b/;
const GUARD_COMPONENTS = new Set(["IfInSessionMode", "ShowIfInSessionMode"]);

/** createXRStore のオプションと、セッション開始時に要求する機能の対応（@pmndrs/xr の buildXRSessionInit）。 */
const V6_FEATURE_OPTIONS: ReadonlyArray<{ option: string; feature: string; byDefault: boolean }> = [
	{ option: "anchors", feature: "anchors", byDefault: true },
	{ option: "handTracking", feature: "hand-tracking", byDefault: true },
	{ option: "layers", feature: "layers", byDefault: true },
	{ option: "meshDetection", feature: "mesh-detection", byDefault: true },
	{ option: "planeDetection", feature: "plane-detection", byDefault: true },
	{ option: "depthSensing", feature: "depth-sensing", byDefault: false },
	{ option: "domOverlay", feature: "dom-overlay", byDefault: true },
	{ option: "hitTest", feature: "hit-test", byDefault: true },
	{ option: "bodyTracking", feature: "body-tracking", byDefault: false },
];

export type FeatureLevel = "required" | "optional";

export interface RequestedFeature {
	level: FeatureLevel;
	/** 利用者が書いたのではなく、ライブラリの既定で要求されるものか */
	byDefault: boolean;
}

export interface StoreRequest {
	/** 要求する機能を静的に確定できたか */
	known: boolean;
	features: Map<string, RequestedFeature>;
	/** customSessionInit で要求を丸ごと差し替えているか */
	custom: boolean;
}

/** `createXRStore(...)` の呼び出し。 */
export class XrStore {
	readonly file: FileModel;
	readonly call: CallLike;
	/** 引数から辿れたオプションのオブジェクトリテラル */
	readonly options: t.ObjectExpression | null;
	/** オプションを静的に読み切れるか */
	readonly known: boolean;
	private readonly project: ProjectModel;
	private cachedRequest: StoreRequest | null = null;

	constructor(project: ProjectModel, file: FileModel, call: CallLike) {
		this.project = project;
		this.file = file;
		this.call = call;
		const argument = unwrap((call.arguments as Node[])[0]);
		let options: t.ObjectExpression | null = null;
		let known = true;
		if (argument) {
			if (argument.type === "ObjectExpression") {
				options = argument;
			} else {
				const path = pathOf(argument);
				const values = path === null ? [] : file.valuesOf(path);
				const only = values.length === 1 ? values[0] : null;
				if (only?.type === "ObjectExpression") options = only;
				else known = false;
			}
		}
		if (options && hasSpread(options)) known = false;
		this.options = options;
		this.known = known;
	}

	/** オプションの値。書かれていなければ null。 */
	option(name: string): Node | null {
		return this.options ? objectPropertyValue(this.options, name) : null;
	}

	/** オプションが書かれている位置（指摘の表示用）。 */
	optionSite(name: string): Node {
		return (this.options ? objectProperty(this.options, name) : null) ?? this.call;
	}

	/** セッション開始時に要求する機能。 */
	get request(): StoreRequest {
		if (this.cachedRequest) return this.cachedRequest;
		const features = new Map<string, RequestedFeature>();
		let known = this.known;

		const custom = this.option("customSessionInit");
		if (custom) {
			const init = this.project.sessionInit(this.file, custom);
			for (const feature of init.required) {
				features.set(feature, { level: "required", byDefault: false });
			}
			for (const feature of init.optional) {
				if (!features.has(feature)) features.set(feature, { level: "optional", byDefault: false });
			}
			this.cachedRequest = { known: known && init.known, features, custom: true };
			return this.cachedRequest;
		}

		const bounded = this.option("bounded");
		if (!bounded) {
			features.set("local-floor", { level: "required", byDefault: true });
		} else {
			const value = booleanValue(bounded);
			if (value === true) {
				features.set("bounded-floor", { level: "required", byDefault: false });
			} else {
				if (value === false) features.set("unbounded", { level: "required", byDefault: false });
				else known = false;
				features.set("local-floor", { level: "required", byDefault: true });
			}
		}

		for (const item of V6_FEATURE_OPTIONS) {
			const node = this.option(item.option);
			if (!node) {
				if (item.byDefault) features.set(item.feature, { level: "optional", byDefault: true });
				continue;
			}
			const flag = booleanValue(node);
			if (flag === false) continue;
			if (flag === true) {
				features.set(item.feature, { level: "optional", byDefault: false });
			} else if (stringValue(node) === "required") {
				features.set(item.feature, { level: "required", byDefault: false });
			} else {
				// domOverlay に要素を渡した場合は、任意として要求される
				if (item.option !== "domOverlay") known = false;
				features.set(item.feature, { level: "optional", byDefault: false });
			}
		}
		this.cachedRequest = { known, features, custom: false };
		return this.cachedRequest;
	}
}

/**
 * createXRStore の frameBufferScaling が指す描画解像度の倍率。
 * "low" は 0.5、"mid" は 1、"high" は端末のネイティブ解像度（倍率は端末によるので null）。
 */
export function storeFramebufferScale(
	store: XrStore,
): { scale: number | null; native: boolean } | null {
	const node = store.option("frameBufferScaling");
	if (!node) return null;
	const preset = stringValue(node);
	if (preset === "low") return { scale: 0.5, native: false };
	if (preset === "mid") return { scale: 1, native: false };
	if (preset === "high") return { scale: null, native: true };
	return { scale: numberValue(node), native: false };
}

export type R3fEntryKind =
	| "enterVR"
	| "enterAR"
	| "enterXR"
	| "VRButton"
	| "ARButton"
	| "XRButton"
	| "startSession"
	| "toggleSession";

/** XRセッションを開始する箇所。 */
export interface R3fEntry {
	kind: R3fEntryKind;
	file: FileModel;
	/** 呼び出し、またはJSX要素 */
	node: Node;
	modes: SessionMode[];
	/** v5のボタンと startSession に渡した sessionInit。渡していなければ null。 */
	init: SessionInit | null;
}

/** `<XR>` の要素。 */
export interface XrProvider {
	file: FileModel;
	element: t.JSXElement;
	hasStore: boolean;
	hasSpread: boolean;
	/** @react-three/xr から直接取り込んだ XR か。自作のモジュール経由なら false（受け取る属性が分からない）。 */
	fromLibrary: boolean;
}

export interface JsxSite {
	file: FileModel;
	element: t.JSXElement;
}

function modeOf(value: string | null): SessionMode {
	switch (value) {
		case "VR":
		case "immersive-vr":
			return "immersive-vr";
		case "AR":
		case "immersive-ar":
			return "immersive-ar";
		case "inline":
			return "inline";
		default:
			return "unknown";
	}
}

/** オブジェクトリテラルの真偽値のプロパティ。なければ undefined、静的に決まらなければ null。 */
function readBoolean(object: t.ObjectExpression, name: string): boolean | null | undefined {
	if (!objectProperty(object, name)) return undefined;
	return booleanValue(objectPropertyValue(object, name));
}

export class R3FModel {
	private readonly project: ProjectModel;
	private cache = new Map<string, unknown>();
	private guardCache = new Map<FunctionNode, boolean>();

	constructor(project: ProjectModel) {
		this.project = project;
	}

	private memo<T>(key: string, compute: () => T): T {
		if (!this.cache.has(key)) this.cache.set(key, compute());
		return this.cache.get(key) as T;
	}

	private get files(): FileModel[] {
		return this.project.files;
	}

	// ---- 何を使っているか ----

	/** @react-three/fiber を使っているか。 */
	get usesFiber(): boolean {
		return this.memo("usesFiber", () => this.files.some((file) => file.usesModule(isFiberSource)));
	}

	/** @react-three/xr を使っているか。 */
	get usesReactXr(): boolean {
		return this.memo("usesReactXr", () =>
			this.files.some((file) => file.usesModule(isReactXrSource)),
		);
	}

	/** @react-three/xr から、指定した名前のどれかを取り込んでいるか。 */
	importsFromXr(names: ReadonlySet<string>): boolean {
		return this.files.some((file) => file.importsAny(isReactXrSource, names));
	}

	/** 指定した名前の取り込みの位置（機能の根拠の表示用）。 */
	importSites(
		matches: (source: string) => boolean,
		names: ReadonlySet<string>,
	): Array<{ file: FileModel; node: Node; name: string }> {
		const out: Array<{ file: FileModel; node: Node; name: string }> = [];
		for (const file of this.files) {
			for (const binding of file.imports.values()) {
				if (names.has(binding.imported) && matches(binding.source)) {
					out.push({ file, node: binding.node, name: binding.imported });
				}
			}
		}
		return out;
	}

	/**
	 * @react-three/xr のAPIの世代。コードの書き方から判断し、
	 * 決め手がなければインストール済みのバージョンを見る。
	 */
	get api(): XrApi | null {
		return this.memo("api", () => {
			if (!this.usesReactXr) return null;
			if (this.stores.length > 0) return "v6";
			if (this.providers.some((provider) => provider.hasStore)) return "v6";
			if (this.importsFromXr(V5_ONLY)) return "v5";
			if (this.importsFromXr(V6_ONLY)) return "v6";
			const major = this.installedMajor;
			if (major !== null) return major >= 6 ? "v6" : "v5";
			// v6の <XR> には store が必須なので、store を渡していなければv5の書き方とみなす
			if (this.providers.length > 0 && this.providers.every((provider) => !provider.hasSpread))
				return "v5";
			return null;
		});
	}

	/**
	 * インストールされている @react-three/xr のメジャーバージョン。
	 * `^6.2.0` のような指定からも読むが、`latest` や `workspace:*` のように決められないものは null。
	 */
	get installedMajor(): number | null {
		const match = /^[\^~]?(\d+)\.\d+/.exec(this.project.environment.reactXrVersion ?? "");
		return match ? Number(match[1]) : null;
	}

	/** `createXRStore(...)` の呼び出し。 */
	get stores(): XrStore[] {
		return this.memo("stores", () => {
			const out: XrStore[] = [];
			for (const file of this.files) {
				for (const call of file.calls) {
					const name = file.canonical(call.callee);
					if (name === null || lastSegment(name) !== "createXRStore") continue;
					const source = file.sourceOf(call.callee);
					if (source === null || !(isReactXrSource(source) || isPmndrsXrSource(source))) continue;
					out.push(new XrStore(this.project, file, call));
				}
			}
			return out;
		});
	}

	/** `<XR>` の要素。 */
	get providers(): XrProvider[] {
		return this.memo("providers", () => {
			if (!this.usesReactXr) return [];
			const out: XrProvider[] = [];
			for (const file of this.files) {
				// 自作のモジュールから取り込み直した XR も拾う（外部パッケージの同名コンポーネントは除く）
				const elements = file.jsxElements(
					(name, source) =>
						name === "XR" && (source === null || source.startsWith(".") || isReactXrSource(source)),
				);
				for (const element of elements) {
					const source = file.componentOf(element).source;
					out.push({
						file,
						element,
						hasStore: jsxAttribute(element, "store") !== null,
						hasSpread: jsxHasSpread(element),
						fromLibrary: source !== null && isReactXrSource(source),
					});
				}
			}
			return out;
		});
	}

	/** `<Canvas>` の要素。 */
	get canvases(): JsxSite[] {
		return this.memo("canvases", () => {
			const out: JsxSite[] = [];
			for (const file of this.files) {
				const elements = file.jsxElements(
					(name, source) => name === "Canvas" && source !== null && isFiberSource(source),
				);
				for (const element of elements) out.push({ file, element });
			}
			return out;
		});
	}

	/** `<XROrigin>` の要素。 */
	get origins(): JsxSite[] {
		return this.memo("origins", () => this.elementsFromXr(new Set(["XROrigin"])));
	}

	/** @react-three/xr のコンポーネントのうち、名前が一致する要素。 */
	elementsFromXr(names: ReadonlySet<string>): JsxSite[] {
		return this.elementsFrom(isReactXrSource, names);
	}

	/** そのパッケージのコンポーネントのうち、名前が一致する要素。 */
	elementsFrom(matches: (source: string) => boolean, names: ReadonlySet<string>): JsxSite[] {
		const out: JsxSite[] = [];
		for (const file of this.files) {
			const elements = file.jsxElements(
				(name, source) => source !== null && matches(source) && names.has(name),
			);
			for (const element of elements) out.push({ file, element });
		}
		return out;
	}

	/** XRセッションを開始する箇所。 */
	get entries(): R3fEntry[] {
		return this.memo("entries", () => {
			const out: R3fEntry[] = [];
			const usesXrLibrary =
				this.usesReactXr || this.files.some((file) => file.usesModule(isPmndrsXrSource));
			for (const file of this.files) {
				if (usesXrLibrary) {
					for (const call of file.methodCalls("enterVR", "enterAR", "enterXR")) {
						const name = methodCall(call)?.name;
						if (name === "enterVR") {
							out.push({ kind: "enterVR", file, node: call, modes: ["immersive-vr"], init: null });
						} else if (name === "enterAR") {
							out.push({ kind: "enterAR", file, node: call, modes: ["immersive-ar"], init: null });
						} else {
							const mode = modeOf(stringValue((call.arguments as Node[])[0]));
							out.push({ kind: "enterXR", file, node: call, modes: [mode], init: null });
						}
					}
				}
				const buttons = file.jsxElements(
					(name, source) =>
						source !== null &&
						isReactXrSource(source) &&
						(name === "VRButton" || name === "ARButton" || name === "XRButton"),
				);
				for (const element of buttons) {
					const kind = file.componentOf(element).name as "VRButton" | "ARButton" | "XRButton";
					const initAttribute = jsxAttribute(element, "sessionInit");
					const init = initAttribute ? this.project.sessionInit(file, initAttribute.value) : null;
					const modes: SessionMode[] =
						kind === "VRButton"
							? ["immersive-vr"]
							: kind === "ARButton"
								? ["immersive-ar"]
								: [modeOf(stringValue(jsxAttribute(element, "mode")?.value))];
					out.push({ kind, file, node: element, modes, init });
				}
				for (const call of file.calls) {
					const name = file.canonical(call.callee);
					if (name !== "startSession" && name !== "toggleSession") continue;
					const source = file.sourceOf(call.callee);
					if (source === null || !isReactXrSource(source)) continue;
					const args = call.arguments as Node[];
					let initNode: Node | null = args[1] ?? null;
					if (name === "toggleSession") {
						const options = unwrap(args[1]);
						initNode =
							options?.type === "ObjectExpression"
								? objectPropertyValue(options, "sessionInit")
								: null;
					}
					out.push({
						kind: name,
						file,
						node: call,
						modes: [modeOf(stringValue(args[0]))],
						init: initNode ? this.project.sessionInit(file, initNode) : null,
					});
				}
			}
			return out;
		});
	}

	/** `useFrame(...)` の呼び出し。R3Fでは、これが毎フレームの処理になる。 */
	get frameCalls(): Array<{ file: FileModel; call: CallLike }> {
		return this.memo("frameCalls", () => {
			const out: Array<{ file: FileModel; call: CallLike }> = [];
			for (const file of this.files) {
				for (const call of file.calls) {
					const name = file.canonical(call.callee);
					if (name === null || lastSegment(name) !== "useFrame") continue;
					const source = file.sourceOf(call.callee);
					if (source === null || !isReactThreeSource(source)) continue;
					out.push({ file, call });
				}
			}
			return out;
		});
	}

	/**
	 * ユーザーの立ち位置を決めるオブジェクト（カメラリグ）への参照。
	 * `<XROrigin ref={origin}>` なら `origin.current`。
	 */
	get rigPaths(): Set<string> {
		return this.memo("rigPaths", () => {
			const rigs = new Set<string>();
			const addRef = (element: t.JSXElement) => {
				const path = pathOf(jsxAttribute(element, "ref")?.value);
				if (path !== null) rigs.add(`${path}.current`);
			};
			for (const file of this.files) {
				for (const element of file.nodes("JSXElement")) {
					const component = file.componentOf(element);
					if (component.name === "XROrigin") {
						addRef(element);
						continue;
					}
					if (!jsxAttribute(element, "ref")) continue;
					// XROrigin や既定のカメラを子に持つ要素も、動かせば視点が動く
					const holdsView = jsxDescendants(element).some((child) => {
						const name = file.componentOf(child).name;
						if (name === "XROrigin") return true;
						return (
							(name === "PerspectiveCamera" || name === "perspectiveCamera") &&
							jsxBoolean(child, "makeDefault") === true
						);
					});
					if (holdsView) addRef(element);
				}
				for (const call of file.callsTo((name) => name === "useXRControllerLocomotion")) {
					const target = pathOf((call.arguments as Node[])[0]);
					if (target !== null) rigs.add(`${target}.current`);
				}
				// v5: const player = useXR((state) => state.player)
				for (const declarator of file.nodes("VariableDeclarator")) {
					const init = unwrap(declarator.init);
					if (!isCall(init) || file.canonical(init.callee) !== "useXR") continue;
					if (declarator.id.type === "Identifier") {
						if (/\.player\b/.test(file.textOf(init))) rigs.add(declarator.id.name);
					} else if (declarator.id.type === "ObjectPattern") {
						for (const property of declarator.id.properties) {
							if (property.type !== "ObjectProperty") continue;
							const key = property.key;
							const value = property.value;
							if (
								key.type === "Identifier" &&
								key.name === "player" &&
								value.type === "Identifier"
							) {
								rigs.add(value.name);
							}
						}
					}
				}
			}
			return rigs;
		});
	}

	// ---- 入力 ----

	/** ポインターイベントのハンドラーを持つ3Dオブジェクトの要素。 */
	get pointerHandlerSites(): JsxSite[] {
		return this.memo("pointerHandlers", () => {
			const out: JsxSite[] = [];
			for (const file of this.files) {
				for (const element of file.nodes("JSXElement")) {
					if (!jsxAttributes(element).some((attribute) => POINTER_HANDLERS.has(attribute.name)))
						continue;
					const component = file.componentOf(element);
					if (OBJECT_ELEMENTS.has(component.name)) {
						out.push({ file, element });
						continue;
					}
					if (!/^[A-Z]/.test(component.name)) continue;
					// DOMのReactコンポーネントと区別するため、R3Fのパッケージか、Canvasの内側にあるものだけを数える
					const fromR3f = component.source !== null && isReactThreeSource(component.source);
					if (fromR3f || this.insideScene(file, element)) out.push({ file, element });
				}
			}
			return out;
		});
	}

	/** 同じファイルの中で、`<Canvas>` か `<XR>` の内側にある要素か。 */
	insideScene(file: FileModel, node: Node): boolean {
		for (const ancestor of file.jsxAncestorsOf(node)) {
			const name = file.componentOf(ancestor).name;
			if (name === "Canvas" || name === "XR") return true;
		}
		return false;
	}

	/** 手のAPIを使っている箇所（手のモデル、関節、手の入力状態）。 */
	get handApiSites(): Array<{ file: FileModel; node: Node }> {
		return this.memo("handApi", () => {
			const out: Array<{ file: FileModel; node: Node }> = [];
			for (const site of this.importSites(isReactXrSource, HAND_API_NAMES)) out.push(site);
			for (const file of this.files) {
				// useXRInputSourceState("hand", "left")
				const calls = file.callsTo(
					(name) => name === "useXRInputSourceState" || name === "useXRInputSourceStateContext",
				);
				for (const call of calls) {
					if (stringValue((call.arguments as Node[])[0]) === "hand") out.push({ file, node: call });
				}
			}
			for (const site of this.elementsFromXr(new Set(["Hands"]))) {
				out.push({ file: site.file, node: site.element });
			}
			return out;
		});
	}

	// ---- XRセッション中かどうかの分岐 ----

	/**
	 * その要素が、XRセッション中は表示されない（または無効になる）ように書かれているか。
	 * 囲んでいる `<IfInSessionMode>`、条件付きの描画、enabled などの属性、コンポーネント内の分岐、
	 * そのコンポーネントを出し分けている親を見る。
	 */
	guardedForSession(file: FileModel, element: t.JSXElement): boolean {
		if (this.guardedLocally(file, element)) return true;
		const component = this.componentAround(file, element);
		if (!component) return false;
		if (this.readsSessionState(file, component)) return true;
		return this.usedOnlyUnderSessionGuard(file, component);
	}

	/** 属性と、囲んでいる条件式・ガード用コンポーネントだけを見た判定。 */
	private guardedLocally(file: FileModel, element: t.JSXElement): boolean {
		for (const attribute of jsxAttributes(element)) {
			if (!["enabled", "disabled", "visible"].includes(attribute.name)) continue;
			if (attribute.value && this.testsSession(file, attribute.value)) return true;
		}
		let child: Node = element;
		for (const ancestor of file.ancestorsOf(element)) {
			if (ancestor.type === "JSXElement") {
				if (GUARD_COMPONENTS.has(file.componentOf(ancestor).name)) return true;
			} else if (ancestor.type === "ConditionalExpression" || ancestor.type === "IfStatement") {
				if (child !== ancestor.test && this.testsSession(file, ancestor.test)) return true;
			} else if (ancestor.type === "LogicalExpression") {
				if (child === ancestor.right && this.testsSession(file, ancestor.left)) return true;
			}
			child = ancestor;
		}
		return false;
	}

	/**
	 * その式や関数が、XRセッション中かどうかで分岐していると読み取れるか。
	 * 条件式や useFrame のコールバックのように、範囲の狭いコードに使う。
	 */
	testsSession(file: FileModel, node: Node): boolean {
		const text = file.textOf(node);
		if (SESSION_FLAG.test(text)) return true;
		if (!SESSION_WORD.test(text)) return false;
		return (
			file.usesModule((source) => isReactXrSource(source) || isPmndrsXrSource(source)) ||
			/\.xr\b/.test(file.text)
		);
	}

	/**
	 * その関数が、XRセッション中かどうかを表す値を読んでいるか。
	 * コンポーネント全体に使うので、`session` という語だけでは判断しない
	 * （セッションを終了するボタンなど、分岐ではない用途と区別できないため）。
	 */
	readsSessionState(file: FileModel, node: Node): boolean {
		return SESSION_FLAG.test(file.textOf(node));
	}

	/** nodeを含む、名前のついたいちばん外側の関数（コンポーネントやフック）。 */
	componentAround(file: FileModel, node: Node): FunctionNode | null {
		let found: FunctionNode | null = null;
		for (const ancestor of file.ancestorsOf(node)) {
			if (isFunction(ancestor) && this.functionName(file, ancestor) !== null) found = ancestor;
		}
		return found;
	}

	private functionName(file: FileModel, fn: FunctionNode): string | null {
		if ((fn.type === "FunctionDeclaration" || fn.type === "FunctionExpression") && fn.id) {
			return fn.id.name;
		}
		const parent = file.parentOf(fn);
		if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") {
			return parent.id.name;
		}
		// memo(...) や forwardRef(...) で包んだコンポーネント
		if (isCall(parent)) {
			const outer = file.parentOf(parent);
			if (outer?.type === "VariableDeclarator" && outer.id.type === "Identifier") {
				return outer.id.name;
			}
		}
		return null;
	}

	/** そのコンポーネントやフックを使っている箇所（JSX要素としての利用と、関数としての呼び出し）。 */
	private usagesOf(
		file: FileModel,
		fn: FunctionNode,
	): Array<{ file: FileModel; node: Node; jsx: boolean }> {
		const name = this.functionName(file, fn);
		if (name === null) return [];
		const out: Array<{ file: FileModel; node: Node; jsx: boolean }> = [];
		for (const candidate of this.files) {
			const locals: string[] = [];
			if (candidate === file) {
				locals.push(name);
			} else {
				for (const [local, binding] of candidate.imports) {
					if (this.project.resolveModule(candidate, binding.source) !== file) continue;
					if (file.exportedFunction(binding.imported) === fn) locals.push(local);
				}
			}
			if (locals.length === 0) continue;
			for (const element of candidate.nodes("JSXElement")) {
				if (locals.includes(jsxName(element)))
					out.push({ file: candidate, node: element, jsx: true });
			}
			for (const call of candidate.calls) {
				const path = pathOf(call.callee);
				if (path === null || !locals.includes(path)) continue;
				// 自分自身の中からの再帰呼び出しは、使われ方の手がかりにならない
				if (candidate === file && file.contains(fn, call)) continue;
				out.push({ file: candidate, node: call, jsx: false });
			}
		}
		return out;
	}

	/**
	 * そのコンポーネントやフックが、XRセッションの状態で出し分けられた場所からしか使われていないか。
	 * `isPresenting ? <VRPlayer /> : <DesktopPlayer />` のように、親が切り替えている構成を見つける。
	 */
	usedOnlyUnderSessionGuard(file: FileModel, fn: FunctionNode, depth = 0): boolean {
		if (depth > 3) return false;
		const cached = this.guardCache.get(fn);
		if (cached !== undefined) return cached;
		// 循環した参照で無限に辿らないよう、調べている間は「分からない」としておく
		this.guardCache.set(fn, false);
		const usages = this.usagesOf(file, fn);
		const result =
			usages.length > 0 &&
			usages.every((usage) => {
				if (usage.jsx && this.guardedLocally(usage.file, usage.node as t.JSXElement)) return true;
				const owner = this.componentAround(usage.file, usage.node);
				if (!owner) return false;
				return this.usedOnlyUnderSessionGuard(usage.file, owner, depth + 1);
			});
		this.guardCache.set(fn, result);
		return result;
	}

	// ---- Canvas の設定 ----

	/**
	 * Canvasのレンダラーでアンチエイリアスが有効か。
	 * R3Fの既定は有効。`gl` に関数やレンダラーを渡している場合は null（判断できない）。
	 */
	canvasAntialias(element: t.JSXElement): boolean | null {
		const attribute = jsxAttribute(element, "gl");
		if (!attribute) return jsxHasSpread(element) ? null : true;
		const value = unwrap(attribute.value);
		if (value?.type !== "ObjectExpression") return null;
		const flag = readBoolean(value, "antialias");
		if (flag === undefined) return hasSpread(value) ? null : true;
		return flag;
	}

	/** `<Canvas camera={{ ... }}>` のオブジェクトリテラル。 */
	canvasCameraOptions(element: t.JSXElement): t.ObjectExpression | null {
		const value = unwrap(jsxAttribute(element, "camera")?.value);
		return value?.type === "ObjectExpression" ? value : null;
	}

	/**
	 * 通常表示用のカメラの設定を持つ箇所。
	 * `<Canvas camera={{ ... }}>` と、dreiの `<PerspectiveCamera makeDefault>`、組み込みの `<perspectiveCamera>`。
	 */
	get cameraSettings(): Array<{
		file: FileModel;
		node: Node;
		label: string;
		position: Array<number | null> | null;
		near: number | null;
	}> {
		return this.memo("cameraSettings", () => {
			const out: Array<{
				file: FileModel;
				node: Node;
				label: string;
				position: Array<number | null> | null;
				near: number | null;
			}> = [];
			for (const { file, element } of this.canvases) {
				const options = this.canvasCameraOptions(element);
				if (!options) continue;
				out.push({
					file,
					node: objectProperty(options, "position") ?? options,
					label: "<Canvas camera>",
					position: numberTuple(objectPropertyValue(options, "position")),
					near: numberValue(objectPropertyValue(options, "near")),
				});
			}
			for (const file of this.files) {
				for (const element of file.nodes("JSXElement")) {
					const component = file.componentOf(element);
					const isDrei =
						component.name === "PerspectiveCamera" &&
						component.source !== null &&
						isDreiSource(component.source);
					if (!isDrei && component.name !== "perspectiveCamera") continue;
					// 既定のカメラにしていないものは、描画に使われるとは限らない
					if (jsxBoolean(element, "makeDefault") !== true) continue;
					const near = jsxAttribute(element, "near");
					out.push({
						file,
						node: element,
						label: `<${component.name} makeDefault>`,
						position: numberTuple(jsxAttribute(element, "position")?.value),
						near: near ? numberValue(near.value) : null,
					});
				}
			}
			return out;
		});
	}
}
