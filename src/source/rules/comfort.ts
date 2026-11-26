import type * as t from "@babel/types";
import { BUDGET_REFERENCES } from "../../core/budgets.js";
import { l } from "../../core/i18n.js";
import {
	booleanValue,
	type ConstResolver,
	type FunctionNode,
	isMember,
	methodCall,
	type Node,
	numberValue,
	objectPropertyValue,
	pathOf,
	stringValue,
	unwrap,
} from "../ast.js";
import type { FileModel } from "../file-model.js";
import { jsxAttribute, jsxNumber, numberTuple } from "../jsx.js";
import type { ProjectModel } from "../project-model.js";
import { isReactPostprocessingSource } from "../r3f.js";
import { defineRule, type SourceRule } from "../rule.js";
import { SKIP_NO_XR } from "./session.js";

/** Vector3 / Euler / Quaternion を書き換えるメソッド。 */
const VALUE_MUTATORS = new Set([
	"set",
	"setX",
	"setY",
	"setZ",
	"setW",
	"setScalar",
	"setComponent",
	"copy",
	"add",
	"addVectors",
	"addScaledVector",
	"addScalar",
	"sub",
	"subVectors",
	"subScalar",
	"multiply",
	"multiplyScalar",
	"divide",
	"divideScalar",
	"lerp",
	"lerpVectors",
	"applyQuaternion",
	"applyMatrix4",
	"applyMatrix3",
	"applyAxisAngle",
	"applyEuler",
	"negate",
	"fromArray",
	"setFromMatrixPosition",
	"setFromSpherical",
	"setFromSphericalCoords",
	"setFromEuler",
	"setFromAxisAngle",
	"setFromRotationMatrix",
	"setFromUnitVectors",
	"setFromQuaternion",
	"setFromVector3",
	"slerp",
	"slerpQuaternions",
	"rotateTowards",
	"multiplyQuaternions",
	"premultiply",
	"invert",
	"identity",
]);
const OBJECT_ROTATORS = new Set([
	"lookAt",
	"rotateX",
	"rotateY",
	"rotateZ",
	"rotateOnAxis",
	"rotateOnWorldAxis",
	"setRotationFromEuler",
	"setRotationFromQuaternion",
	"setRotationFromAxisAngle",
	"setRotationFromMatrix",
	"applyQuaternion",
	"applyMatrix4",
]);
const OBJECT_TRANSLATORS = new Set(["translateX", "translateY", "translateZ", "translateOnAxis"]);

type Part = "position" | "rotation" | "quaternion" | "projection";

interface TransformWrite {
	node: Node;
	/** 書き換えられるオブジェクト（カメラやリグ）の参照 */
	target: string;
	part: Part;
	axis: "x" | "y" | "z" | "w" | null;
	/** "=" "+=" などの代入演算子、またはメソッド名 */
	operator: string;
	isCall: boolean;
	/** 代入の右辺、またはメソッドの主な引数 */
	value: Node | null;
	args: Node[];
}

const AXIS_OF_METHOD: Record<string, "x" | "y" | "z"> = {
	rotateX: "x",
	rotateY: "y",
	rotateZ: "z",
	translateX: "x",
	translateY: "y",
	translateZ: "z",
	setX: "x",
	setY: "y",
	setZ: "z",
};

/** ファイル内で、対象オブジェクトの位置・向き・投影を書き換えている箇所を列挙する。 */
function* transformWrites(
	file: FileModel,
	isTarget: (path: string) => boolean,
): Generator<TransformWrite> {
	for (const node of file.nodes("AssignmentExpression")) {
		const path = pathOf(node.left);
		if (path === null) continue;
		const transform = /^(.+)\.(position|rotation|quaternion)(?:\.([xyzw]))?$/.exec(path);
		if (transform) {
			const target = transform[1] as string;
			if (!isTarget(target)) continue;
			yield {
				node,
				target,
				part: transform[2] as Part,
				axis: (transform[3] as TransformWrite["axis"] | undefined) ?? null,
				operator: node.operator,
				isCall: false,
				value: node.right,
				args: [],
			};
			continue;
		}
		const projection = /^(.+)\.(fov|zoom)$/.exec(path);
		if (projection) {
			const target = projection[1] as string;
			if (!isTarget(target)) continue;
			yield {
				node,
				target,
				part: "projection",
				axis: null,
				operator: node.operator,
				isCall: false,
				value: node.right,
				args: [],
			};
		}
	}
	for (const call of file.calls) {
		const method = methodCall(call);
		if (!method) continue;
		const object = pathOf(method.object);
		if (object === null) continue;
		const args = call.arguments as Node[];
		const part = /^(.+)\.(position|rotation|quaternion)$/.exec(object);
		if (part && VALUE_MUTATORS.has(method.name)) {
			const target = part[1] as string;
			if (!isTarget(target)) continue;
			yield {
				node: call,
				target,
				part: part[2] as Part,
				axis: AXIS_OF_METHOD[method.name] ?? null,
				operator: method.name,
				isCall: true,
				value: args[0] ?? null,
				args,
			};
			continue;
		}
		if (!isTarget(object)) continue;
		if (OBJECT_ROTATORS.has(method.name)) {
			yield {
				node: call,
				target: object,
				part: "rotation",
				axis: AXIS_OF_METHOD[method.name] ?? null,
				operator: method.name,
				isCall: true,
				value: args[0] ?? null,
				args,
			};
		} else if (OBJECT_TRANSLATORS.has(method.name)) {
			yield {
				node: call,
				target: object,
				part: "position",
				axis: AXIS_OF_METHOD[method.name] ?? null,
				operator: method.name,
				isCall: true,
				value: args[method.name === "translateOnAxis" ? 1 : 0] ?? null,
				args,
			};
		}
	}
}

/** `const SNAP = Math.PI / 6` のような定数の初期値を引く。 */
function constResolver(file: FileModel): ConstResolver {
	return (identifier: t.Identifier) => {
		const values = file.valuesOf(identifier.name);
		return values.length === 1 ? (values[0] ?? null) : null;
	};
}

function functionLabel(file: FileModel, fn: FunctionNode): string {
	if ((fn.type === "FunctionDeclaration" || fn.type === "FunctionExpression") && fn.id)
		return `${fn.id.name}()`;
	if (fn.type === "ClassMethod" || fn.type === "ObjectMethod") {
		if (fn.key.type === "Identifier") return `${fn.key.name}()`;
	}
	const parent = file.parentOf(fn);
	if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier")
		return `${parent.id.name}()`;
	if (parent?.type === "ClassProperty" && parent.key.type === "Identifier")
		return `${parent.key.name}()`;
	return `L${file.lineOf(fn.start ?? 0)}`;
}

function presentingTest(file: FileModel, node: Node): boolean {
	for (const ancestor of file.ancestorsOf(node)) {
		if (ancestor.type === "IfStatement" || ancestor.type === "ConditionalExpression") {
			if (/isPresenting/.test(file.textOf(ancestor.test))) return true;
		} else if (ancestor.type === "LogicalExpression") {
			if (/isPresenting/.test(file.textOf(ancestor.left))) return true;
		}
	}
	return false;
}

/** XRセッション中は実行されないように分岐されているか。 */
function guardedForXr(
	project: ProjectModel,
	file: FileModel,
	node: Node,
	owner: FunctionNode,
): boolean {
	if (presentingTest(file, node)) return true;
	if (/isPresenting/.test(file.textOf(owner))) return true;
	if (project.usesR3F) {
		// useFrame のコールバックか、それを持つコンポーネントがXRセッションの状態を見ている
		const r3f = project.r3f;
		if (r3f.testsSession(file, owner)) return true;
		const component = r3f.componentAround(file, owner) ?? owner;
		if (r3f.readsSessionState(file, component)) return true;
		// 親が `isPresenting ? <VRPlayer /> : <DesktopPlayer />` のように出し分けている
		if (r3f.usedOnlyUnderSessionGuard(file, component)) return true;
	}
	// 呼び出し側で `if (!renderer.xr.isPresenting) update()` としている場合
	const callers: Array<{ file: FileModel; call: Node }> = [];
	for (const candidate of project.files) {
		for (const call of candidate.calls) {
			if (project.resolveFunction(candidate, call.callee)?.fn === owner)
				callers.push({ file: candidate, call });
		}
	}
	return callers.length > 0 && callers.every((caller) => presentingTest(caller.file, caller.call));
}

/** カメラリグへの参照かを調べる。`const origin = originRef.current` のような別名も辿る。 */
function rigMatcher(project: ProjectModel, file: FileModel): (path: string) => boolean {
	const rigs = project.rigPaths;
	return (path) => {
		if (rigs.has(path)) return true;
		return file.valuesOf(path).some((value) => {
			const source = pathOf(value);
			return source !== null && rigs.has(source);
		});
	};
}

/** `useXRControllerLocomotion(target, translation, rotation)` の呼び出し。 */
function locomotionCalls(
	project: ProjectModel,
): Array<{ file: FileModel; args: Node[]; node: Node }> {
	const out: Array<{ file: FileModel; args: Node[]; node: Node }> = [];
	for (const file of project.files) {
		for (const call of file.callsTo((name) => name === "useXRControllerLocomotion")) {
			out.push({ file, args: call.arguments as Node[], node: call });
		}
	}
	return out;
}

// ---- comfort/camera-transform-in-xr ----

const cameraTransformInXr = defineRule(
	{
		id: "comfort/camera-transform-in-xr",
		category: "comfort",
		severity: "warning",
		title: l("XR中に無視されるカメラ操作がない", "No camera motion that is ignored in XR"),
		description: l(
			"XRセッション中、Three.jsはカメラの位置と向きを毎フレーム、ヘッドセットの姿勢で上書きします。描画ループの中で camera.position や camera.rotation を書き換えても反映されず、通常表示とXRで見え方が食い違います。",
			"During an XR session Three.js overwrites the camera position and orientation with the headset pose every frame. Writing camera.position or camera.rotation in the render loop has no effect, so the desktop view and the XR view diverge.",
		),
		r3f: {
			description: l(
				"XRセッション中のカメラの位置と向きは、毎フレーム、ヘッドセットの姿勢で決まります。useFrame の中で camera.position や camera.rotation を書き換えても反映されず、通常表示とXRで見え方が食い違います。",
				"During an XR session the camera position and orientation come from the headset pose every frame. Writing camera.position or camera.rotation inside useFrame has no effect, so the desktop view and the XR view diverge.",
			),
		},
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		const groups = new Map<
			string,
			{
				file: FileModel;
				first: Node;
				count: number;
				target: string;
				label: string;
				useFrame: boolean;
			}
		>();
		for (const file of project.files) {
			for (const write of transformWrites(file, (path) => project.isCameraPath(path))) {
				const context = project.loopContext(file, write.node);
				if (!context || !project.loopRunsInXr(context.reach)) continue;
				const owner = project.executionOwner(file, write.node);
				if (!owner || guardedForXr(project, file, write.node, owner)) continue;
				const key = `${file.path}:${owner.start}:${write.target}`;
				const group = groups.get(key);
				if (group) group.count += 1;
				else
					groups.set(key, {
						file,
						first: write.node,
						count: 1,
						target: write.target,
						label: functionLabel(file, owner),
						useFrame: context.reach.kinds.has("useFrame"),
					});
			}
		}
		for (const group of groups.values()) {
			report({
				file: group.file,
				node: group.first,
				message: group.useFrame
					? l(
							`useFrame（${group.label}）の中で ${group.target} の位置や向きを書き換えています（${group.count}箇所）。XRセッション中はヘッドセットの姿勢で上書きされるため反映されません。`,
							`useFrame (${group.label}) writes the position or orientation of ${group.target} (${group.count} place(s)). During an XR session these are overwritten by the headset pose and have no effect.`,
						)
					: l(
							`描画ループ（${group.label}）の中で ${group.target} の位置や向きを書き換えています（${group.count}箇所）。XRセッション中はヘッドセットの姿勢で上書きされるため反映されません。`,
							`The render loop (${group.label}) writes the position or orientation of ${group.target} (${group.count} place(s)). During an XR session these are overwritten by the headset pose and have no effect.`,
						),
				hint: project.usesR3F
					? l(
							"通常表示だけの演出なら、XRセッション中は実行しないようにしてください（`if (state.gl.xr.isPresenting) return` など）。XRでも視点を動かすなら <XROrigin> を動かします。ただし視点を強制的に動かすと酔いの原因になります。",
							"If this is a desktop-only effect, skip it during XR sessions (for example `if (state.gl.xr.isPresenting) return`). To move the viewpoint in XR as well, move <XROrigin>, keeping in mind that forced viewpoint motion causes discomfort.",
						)
					: l(
							"通常表示だけの演出なら `if (!renderer.xr.isPresenting)` で囲んでください。XRでも視点を動かすなら、カメラをGroup（リグ）の子にしてリグを動かします。ただし視点を強制的に動かすと酔いの原因になります。",
							"If this is a desktop-only effect, wrap it in `if (!renderer.xr.isPresenting)`. To move the viewpoint in XR as well, parent the camera to a Group (rig) and move the rig, keeping in mind that forced viewpoint motion causes discomfort.",
						),
				data: { camera: group.target, writes: group.count },
			});
		}
		return undefined;
	},
);

// ---- comfort/forced-camera-rotation ----

/** スナップターンとみなす最小の角度（10度）。これ未満の回転を毎フレーム足すのはスムーズターン。 */
const SNAP_MIN_RADIANS = (10 * Math.PI) / 180;
const TIME_BASED =
	/\b(delta|dt|deltaTime|elapsed|elapsedTime|frameTime)\b|getDelta\s*\(|getElapsedTime\s*\(/i;
const ANALOG = /\b(axes|axis|stick|thumbstick)\b/i;

type RotationKind = "tilt" | "smooth-yaw" | "continuous";

function isUpAxis(file: FileModel, node: Node | undefined): boolean {
	if (!node) return false;
	const text = file.textOf(node);
	return /Vector3\(\s*0\s*,\s*1\s*,\s*0\s*\)/.test(text) || /\b(up|yAxis|Y_AXIS|UP)\b/.test(text);
}

function classifyYaw(
	file: FileModel,
	write: TransformWrite,
	amountNode: Node | null,
	incremental: boolean,
	context: { conditional: boolean } | null,
): RotationKind | null {
	// イベントハンドラーなど、ループの外での回転はスナップターンとして扱う
	if (!context) return null;
	const amount = numberValue(amountNode, constResolver(file));
	const text = amountNode ? file.textOf(amountNode) : "";
	if (incremental) {
		if (amount !== null) {
			if (amount === 0) return null;
			if (Math.abs(amount) >= SNAP_MIN_RADIANS && context.conditional) return null;
			return "smooth-yaw";
		}
		if (TIME_BASED.test(text) || !context.conditional) return "smooth-yaw";
		if (/snap/i.test(text)) return null;
		return ANALOG.test(text) ? "smooth-yaw" : null;
	}
	if (amount !== null) return null;
	if (/snap/i.test(text)) return null;
	if (TIME_BASED.test(text) || /lerp|damp|smooth|Math\.(sin|cos)/i.test(text)) return "smooth-yaw";
	return write.isCall || !context.conditional ? "smooth-yaw" : null;
}

function classifyRotation(
	project: ProjectModel,
	file: FileModel,
	write: TransformWrite,
): RotationKind | null {
	const context = project.loopContext(file, write.node);
	const resolver = constResolver(file);
	const generic = (): RotationKind | null => {
		if (!context) return null;
		const text = file.textOf(write.node);
		return !context.conditional || TIME_BASED.test(text) ? "continuous" : null;
	};

	if (write.part === "quaternion") return generic();

	if (write.isCall) {
		switch (write.operator) {
			case "rotateX":
			case "rotateZ":
			case "setX":
			case "setZ":
				return numberValue(write.value, resolver) === 0 ? null : "tilt";
			case "rotateY":
				return classifyYaw(file, write, write.value, true, context);
			case "setY":
				return classifyYaw(file, write, write.value, false, context);
			case "rotateOnAxis":
			case "rotateOnWorldAxis":
				if (isUpAxis(file, write.args[0]))
					return classifyYaw(file, write, write.args[1] ?? null, true, context);
				return generic();
			case "set": {
				// rotation.set(x, y, z)
				const x = numberValue(write.args[0], resolver);
				const z = numberValue(write.args[2], resolver);
				if (x === 0 && z === 0)
					return classifyYaw(file, write, write.args[1] ?? null, false, context);
				return "tilt";
			}
			default:
				return generic();
		}
	}

	if (write.axis === "x" || write.axis === "z") {
		return numberValue(write.value, resolver) === 0 ? null : "tilt";
	}
	if (write.axis === "y") {
		const incremental = write.operator === "+=" || write.operator === "-=";
		return classifyYaw(file, write, write.value, incremental, context);
	}
	return generic();
}

const forcedCameraRotation = defineRule(
	{
		id: "comfort/forced-camera-rotation",
		category: "comfort",
		severity: "error",
		title: l(
			"視点を強制的に回転させていない",
			"The viewpoint is not rotated against the user's will",
		),
		description: l(
			"カメラを子に持つオブジェクト（カメラリグ）を回すと、ユーザーの頭の動きと関係なく視界が回ります。水平が傾く回転や、連続して回り続ける回転は酔いの原因になります。Metaのガイドラインは、スナップ回転を優先し、不自然なカメラの動きを避けるよう求めています。",
			"Rotating the object that holds the camera (the camera rig) turns the view regardless of the user's head. Tilting the horizon or rotating continuously causes discomfort. Meta's guidelines ask to prefer snap turning and to avoid unnatural camera motion.",
		),
		references: [BUDGET_REFERENCES.metaComfort],
		r3f: {
			description: l(
				"<XROrigin> はユーザーの立ち位置そのものです。これを回すと、ユーザーの頭の動きと関係なく視界が回ります。水平が傾く回転や、連続して回り続ける回転は酔いの原因になります。Metaのガイドラインは、スナップ回転を優先し、不自然なカメラの動きを避けるよう求めています。",
				"<XROrigin> is where the user stands. Rotating it turns the view regardless of the user's head. Tilting the horizon or rotating continuously causes discomfort. Meta's guidelines ask to prefer snap turning and to avoid unnatural camera motion.",
			),
		},
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		const rigs = project.rigPaths;
		const origins = project.r3f.origins;
		if (rigs.size === 0 && origins.length === 0) {
			return l(
				"カメラリグ（camera を子に持つオブジェクト、または <XROrigin>）が見つかりません。",
				"No camera rig (an object that holds the camera, or <XROrigin>) was found.",
			);
		}

		// <XROrigin rotation={[x, y, z]}> のように、最初から傾けている場合
		for (const { file, element } of origins) {
			const rotation = numberTuple(jsxAttribute(element, "rotation")?.value);
			const x = rotation ? rotation[0] : jsxNumber(element, "rotation-x");
			const z = rotation ? rotation[2] : jsxNumber(element, "rotation-z");
			const tilted = [x, z].some((value) => typeof value === "number" && value !== 0);
			if (!tilted) continue;
			report({
				file,
				node: element.openingElement,
				severity: "error",
				message: l(
					"<XROrigin> を前後または左右に傾けています。視界の水平が傾くと強い酔いにつながります。",
					"<XROrigin> is pitched or rolled. Tilting the horizon is a strong trigger for motion sickness.",
				),
				hint: l(
					"<XROrigin> の回転は垂直軸まわり（rotation-y）だけにしてください。乗り物の傾きなどは、周囲のオブジェクトを動かして表現します。",
					"Rotate <XROrigin> only around the vertical axis (rotation-y). Express vehicle tilt and similar effects by moving the surrounding objects.",
				),
				data: { rig: "XROrigin", kind: "tilt" },
			});
		}

		// useXRControllerLocomotion の回転は、既定ではスナップターン（45度ずつ）
		for (const { file, args, node } of locomotionCalls(project)) {
			const rotation = unwrap(args[2]);
			if (rotation?.type !== "ObjectExpression") continue;
			if (stringValue(objectPropertyValue(rotation, "type")) !== "smooth") continue;
			report({
				file,
				node,
				severity: "warning",
				message: l(
					'useXRControllerLocomotion の回転を type: "smooth" にしています（スムーズターン）。視界が連続して回ると酔いやすくなります。',
					'useXRControllerLocomotion uses type: "smooth" for rotation (smooth turning). A continuously turning view is uncomfortable for many users.',
				),
				hint: l(
					'既定のスナップターン（type: "snap"）に戻すか、設定で選べるようにしてください。',
					'Go back to the default snap turning (type: "snap"), or let users choose in settings.',
				),
				data: { rig: "useXRControllerLocomotion", kind: "smooth-yaw" },
			});
		}

		const reported = new Set<string>();
		for (const file of project.files) {
			for (const write of transformWrites(file, rigMatcher(project, file))) {
				if (write.part !== "rotation" && write.part !== "quaternion") continue;
				const kind = classifyRotation(project, file, write);
				if (kind === null) continue;
				const owner = project.executionOwner(file, write.node);
				const key = `${file.path}:${owner?.start ?? "top"}:${write.target}:${kind}`;
				if (reported.has(key)) continue;
				reported.add(key);
				if (kind === "tilt") {
					report({
						file,
						node: write.node,
						severity: "error",
						message: l(
							`カメラリグ（${write.target}）を前後または左右に傾けています。視界の水平が傾くと強い酔いにつながります。`,
							`The camera rig (${write.target}) is pitched or rolled. Tilting the horizon is a strong trigger for motion sickness.`,
						),
						hint: l(
							"リグの回転は垂直軸まわり（rotation.y）だけにしてください。乗り物の傾きなどは、リグではなく周囲のオブジェクトを動かして表現します。",
							"Rotate the rig only around the vertical axis (rotation.y). Express vehicle tilt and similar effects by moving the surrounding objects rather than the rig.",
						),
						data: { rig: write.target, kind },
					});
				} else if (kind === "smooth-yaw") {
					report({
						file,
						node: write.node,
						severity: "warning",
						message: l(
							`カメラリグ（${write.target}）を描画ループの中で少しずつ回転させています（スムーズターン）。視界が連続して回ると酔いやすくなります。`,
							`The camera rig (${write.target}) is rotated a little every frame (smooth turning). A continuously turning view is uncomfortable for many users.`,
						),
						hint: l(
							"一定角度ずつ切り替えるスナップターンを既定にするか、設定で選べるようにしてください。",
							"Make snap turning (a fixed angle per input) the default, or let users choose in settings.",
						),
						data: { rig: write.target, kind },
					});
				} else {
					report({
						file,
						node: write.node,
						severity: "warning",
						message: l(
							`カメラリグ（${write.target}）の向きを毎フレーム書き換えています。ユーザーの操作によらない視点の回転は酔いの原因になります。`,
							`The orientation of the camera rig (${write.target}) is rewritten every frame. Rotating the viewpoint without user input causes discomfort.`,
						),
						hint: l(
							"視点の向きはユーザーの頭の動きに任せてください。向きを変える必要があるときは、フェードを挟んで一度に切り替えます。",
							"Leave the view direction to the user's head. When the direction must change, switch it at once behind a fade.",
						),
						data: { rig: write.target, kind },
					});
				}
			}
		}
		return undefined;
	},
);

// ---- comfort/smooth-locomotion ----

const INCREMENTAL_POSITION = new Set([
	"add",
	"addVectors",
	"addScaledVector",
	"sub",
	"lerp",
	"lerpVectors",
	"translateX",
	"translateY",
	"translateZ",
	"translateOnAxis",
]);

const smoothLocomotion = defineRule(
	{
		id: "comfort/smooth-locomotion",
		category: "comfort",
		severity: "info",
		title: l(
			"スムーズ移動に酔い対策の選択肢がある",
			"Smooth locomotion comes with comfort options",
		),
		description: l(
			"カメラリグを毎フレーム動かす移動（スムーズ移動）は、体が動いていないのに視界だけが動くため、酔いやすい人がいます。Metaのガイドラインは、テレポートなどの選択肢を優先し、急な加速を避けるよう求めています。",
			"Moving the camera rig every frame (smooth locomotion) moves the view while the body stays still, which some users cannot tolerate. Meta's guidelines ask to prefer options such as teleportation and to avoid sudden acceleration.",
		),
		references: [BUDGET_REFERENCES.metaComfort],
		r3f: {
			description: l(
				"<XROrigin> を毎フレーム動かす移動（スムーズ移動）は、体が動いていないのに視界だけが動くため、酔いやすい人がいます。useXRControllerLocomotion もこの方式です。Metaのガイドラインは、テレポートなどの選択肢を優先し、急な加速を避けるよう求めています。",
				"Moving <XROrigin> every frame (smooth locomotion) moves the view while the body stays still, which some users cannot tolerate. useXRControllerLocomotion works this way too. Meta's guidelines ask to prefer options such as teleportation and to avoid sudden acceleration.",
			),
		},
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		const rigs = project.rigPaths;
		if (rigs.size === 0) {
			return l(
				"カメラリグ（camera を子に持つオブジェクト、または <XROrigin>）を動かすコードが見つかりません。",
				"No code that moves a camera rig (an object that holds the camera, or <XROrigin>) was found.",
			);
		}

		// useXRControllerLocomotion は、スティックで <XROrigin> を連続的に動かす
		const offersTeleport = project.r3f.importsFromXr(
			new Set(["TeleportTarget", "TeleportationPlane", "useTeleportation"]),
		);
		for (const { file, args, node } of locomotionCalls(project)) {
			if (offersTeleport || booleanValue(args[1]) === false) continue;
			report({
				file,
				node,
				message: l(
					"useXRControllerLocomotion で、スティックによるスムーズ移動を行っています。テレポートなどの別の移動手段は見つかりません。",
					"useXRControllerLocomotion provides smooth thumbstick locomotion. No alternative such as teleportation was found.",
				),
				hint: l(
					"<TeleportTarget> によるテレポート移動も用意するか、移動中に視野の周辺を暗くするなど、酔いを抑える選択肢を用意してください。",
					"Offer teleportation with <TeleportTarget> as well, or comfort options such as darkening the periphery while moving.",
				),
				data: { rig: "useXRControllerLocomotion" },
			});
		}

		const reported = new Set<string>();
		for (const file of project.files) {
			for (const write of transformWrites(file, rigMatcher(project, file))) {
				if (write.part !== "position") continue;
				const context = project.loopContext(file, write.node);
				if (!context) continue;
				const incremental = write.isCall
					? INCREMENTAL_POSITION.has(write.operator)
					: write.operator === "+=" || write.operator === "-=";
				if (!incremental && context.conditional) continue;
				if (!incremental && numberValue(write.value) !== null) continue;
				const owner = project.executionOwner(file, write.node);
				const key = `${file.path}:${owner?.start ?? "top"}:${write.target}`;
				if (reported.has(key)) continue;
				reported.add(key);
				report({
					file,
					node: write.node,
					message: context.reach.kinds.has("useFrame")
						? l(
								`カメラリグ（${write.target}）を useFrame の中で毎フレーム移動させています（スムーズ移動）。`,
								`The camera rig (${write.target}) is moved every frame inside useFrame (smooth locomotion).`,
							)
						: l(
								`カメラリグ（${write.target}）を描画ループの中で移動させています（スムーズ移動）。`,
								`The camera rig (${write.target}) is moved in the render loop (smooth locomotion).`,
							),
					hint: l(
						"テレポート移動を用意するか、移動中に視野の周辺を暗くするなど、酔いを抑える選択肢を用意してください。急な加速と減速、ユーザーの操作によらない移動は避けます。",
						"Offer teleportation, or comfort options such as darkening the periphery while moving. Avoid sudden acceleration and deceleration, and movement the user did not initiate.",
					),
					data: { rig: write.target },
				});
			}
		}
		return undefined;
	},
);

// ---- comfort/camera-start-pose ----

const cameraStartPose = defineRule(
	{
		id: "comfort/camera-start-pose",
		category: "comfort",
		severity: "info",
		title: l(
			"XRでの開始位置を意図どおりに決めている",
			"The XR starting position is set deliberately",
		),
		description: l(
			"XRセッション中のカメラは参照空間の原点を基準にヘッドセットの姿勢で動きます。通常表示のために設定した camera.position はXRでは使われないため、ユーザーは原点から体験を始めます。原点にモデルが置かれていると、その中に立つことになります。",
			"In an XR session the camera follows the headset pose relative to the reference-space origin. The camera.position set for the desktop view is not used, so users start at the origin. If a model sits at the origin, they start inside it.",
		),
		r3f: {
			description: l(
				"XRセッション中のカメラは参照空間の原点を基準にヘッドセットの姿勢で動きます。<Canvas camera={{ position }}> で決めた通常表示用の位置はXRでは使われないため、ユーザーは原点から体験を始めます。開始位置は <XROrigin> で決めます。",
				"In an XR session the camera follows the headset pose relative to the reference-space origin. The desktop position from <Canvas camera={{ position }}> is not used, so users start at the origin. The starting position is set with <XROrigin>.",
			),
		},
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;

		// React Three Fiber: <XROrigin> もリグもなければ、XRでの開始位置は原点になる
		const r3f = project.r3f;
		if (r3f.origins.length === 0 && r3f.rigPaths.size === 0) {
			for (const setting of r3f.cameraSettings) {
				const position = setting.position;
				if (!position) continue;
				const [x, y, z] = position;
				if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") continue;
				if (Math.hypot(x, z) <= 1 && y >= 0 && y <= 3) continue;
				report({
					file: setting.file,
					node: setting.node,
					message: l(
						`${setting.label} の position を (${x}, ${y}, ${z}) に設定していますが、XRセッション中はこの位置は使われません。ユーザーは参照空間の原点（床の上の 0, 0, 0）から体験を始めます。`,
						`${setting.label} sets position to (${x}, ${y}, ${z}), but this position is not used during an XR session. Users start at the reference-space origin (0, 0, 0 on the floor).`,
					),
					hint:
						r3f.api === "v5"
							? l(
									"XRでの開始位置を変えるには、useXR((state) => state.player) で取得したグループの位置を設定してください。原点付近に立って違和感のない配置かも確認します。",
									"To change the XR starting position, position the group returned by useXR((state) => state.player). Also check that standing at the origin makes sense for the scene.",
								)
							: l(
									`XRでの開始位置を変えるには、<XROrigin position={[${x}, 0, ${z}]} /> のように <XROrigin> を置いてください。原点付近に立って違和感のない配置かも確認します。`,
									`To change the XR starting position, place an <XROrigin>, for example <XROrigin position={[${x}, 0, ${z}]} />. Also check that standing at the origin makes sense for the scene.`,
								),
					data: { x, y, z },
				});
			}
		}

		// XRをR3Fだけで扱う構成では、new PerspectiveCamera() で作ったカメラは別のレンダラーのもの
		if (project.xrOnlyOnR3F) return undefined;
		const done = new Set<string>();
		for (const file of project.files) {
			for (const write of transformWrites(file, (path) => project.cameraPaths.has(path))) {
				if (write.part !== "position" || done.has(write.target)) continue;
				if (project.loopContext(file, write.node)) continue;
				if (project.cameraHasRig(write.target)) continue;
				if (!write.isCall || write.operator !== "set") continue;
				const x = numberValue(write.args[0]);
				const y = numberValue(write.args[1]);
				const z = numberValue(write.args[2]);
				if (x === null || y === null || z === null) continue;
				const horizontal = Math.hypot(x, z);
				if (horizontal <= 1 && y >= 0 && y <= 3) continue;
				done.add(write.target);
				report({
					file,
					node: write.node,
					message: l(
						`${write.target}.position を (${x}, ${y}, ${z}) に設定していますが、XRセッション中はこの位置は使われません。ユーザーは参照空間の原点（床の上の 0, 0, 0）から体験を始めます。`,
						`${write.target}.position is set to (${x}, ${y}, ${z}), but this position is not used during an XR session. Users start at the reference-space origin (0, 0, 0 on the floor).`,
					),
					hint: l(
						"XRでの開始位置を変えるには、カメラをGroup（リグ）の子にしてリグの位置を設定してください。原点付近に立って違和感のない配置かも確認します。",
						"To change the XR starting position, parent the camera to a Group (rig) and position the rig. Also check that standing at the origin makes sense for the scene.",
					),
					data: { x, y, z },
				});
			}
		}
		return undefined;
	},
);

// ---- comfort/near-plane ----

const NEAR_MAX = 0.2;

const nearPlane = defineRule(
	{
		id: "comfort/near-plane",
		category: "comfort",
		severity: "warning",
		title: l(
			"near クリップ面が手元を欠けさせない",
			"The near clipping plane does not cut off nearby objects",
		),
		description: l(
			"Three.jsはカメラの near と far をXRセッションの描画範囲に使います。near が大きいと、顔の近くに来た手やコントローラー、手元のUIが欠けて見えます。",
			"Three.js uses the camera's near and far as the depth range of the XR session. A large near value clips hands, controllers and nearby UI when they come close to the face.",
		),
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		// @react-three/xr v6 は、セッション中の描画カメラを gl.xr.getCamera() に差し替える。
		// このカメラの near は既定値のままなので、Canvasのカメラの near はXRに影響しない。
		const r3f = project.r3f;
		if (r3f.api === "v6" && project.xrOnlyOnR3F) {
			return l(
				"@react-three/xr v6 は、XRセッション中はXR用のカメラに差し替えるため、Canvasのカメラの near は使われません。",
				"@react-three/xr v6 switches to its own XR camera during a session, so the near plane of the Canvas camera is not used.",
			);
		}
		const check = (file: FileModel, node: Node, valueNode: Node | null | undefined) => {
			const near = numberValue(valueNode);
			if (near === null || near <= NEAR_MAX) return;
			report({
				file,
				node,
				message: l(
					`カメラの near が ${near} です。XRでは ${near}m より手前が描画されず、手やコントローラー、近くのUIが欠けて見えます。`,
					`The camera near plane is ${near}. In XR nothing closer than ${near} m is drawn, so hands, controllers and nearby UI get clipped.`,
				),
				hint: l("near は 0.1 以下にしてください。", "Use a near value of 0.1 or less."),
				data: { near },
			});
		};
		for (const file of project.files) {
			for (const node of file.nodes("NewExpression")) {
				if (file.className(node) !== "PerspectiveCamera") continue;
				check(file, node, (node.arguments as Node[])[2]);
			}
			for (const node of file.nodes("AssignmentExpression")) {
				if (node.operator !== "=") continue;
				const left = unwrap(node.left);
				if (!isMember(left)) continue;
				const path = pathOf(left);
				if (path === null || !path.endsWith(".near")) continue;
				if (!project.isCameraPath(path.slice(0, -".near".length))) continue;
				check(file, node, node.right);
			}
		}
		// <Canvas camera={{ near }}> と <PerspectiveCamera makeDefault near>
		for (const setting of r3f.cameraSettings) {
			if (setting.near === null || setting.near <= NEAR_MAX) continue;
			report({
				file: setting.file,
				node: setting.node,
				message: l(
					`${setting.label} の near が ${setting.near} です。XRでは ${setting.near}m より手前が描画されず、手やコントローラー、近くのUIが欠けて見えます。`,
					`${setting.label} sets near to ${setting.near}. In XR nothing closer than ${setting.near} m is drawn, so hands, controllers and nearby UI get clipped.`,
				),
				hint: l("near は 0.1 以下にしてください。", "Use a near value of 0.1 or less."),
				data: { near: setting.near },
			});
		}
		return undefined;
	},
);

// ---- comfort/disorienting-post-effects ----

/** 画面全体にかける効果のうち、ヘッドセットでは不快感につながりやすいもの。 */
const DISORIENTING_EFFECTS: Record<string, { ja: string; en: string }> = {
	BokehPass: {
		ja: "被写界深度（ぼけ）は、ユーザーが実際に見ている場所と関係なく視界の一部をぼかします。",
		en: "Depth of field blurs parts of the view regardless of where the user is actually looking.",
	},
	AfterimagePass: {
		ja: "残像は、頭を動かすたびに視界全体をにじませます。",
		en: "Afterimages smear the whole view every time the head moves.",
	},
	GlitchPass: {
		ja: "グリッチは、視界全体を突然ずらしたり歪めたりします。",
		en: "Glitch effects suddenly shift and distort the whole view.",
	},
	FilmPass: {
		ja: "フィルムノイズや走査線は、顔に貼り付いた模様のように見えます。",
		en: "Film grain and scanlines look like a pattern stuck to the face.",
	},
	DotScreenPass: {
		ja: "画面に固定された網点は、顔に貼り付いた模様のように見えます。",
		en: "A dot screen fixed to the display looks like a pattern stuck to the face.",
	},
	HalftonePass: {
		ja: "画面に固定された網点は、顔に貼り付いた模様のように見えます。",
		en: "A halftone fixed to the display looks like a pattern stuck to the face.",
	},
	RenderPixelatedPass: {
		ja: "ピクセル化は、頭を動かすたびに視界全体をちらつかせます。",
		en: "Pixelation makes the whole view flicker every time the head moves.",
	},
};

const BLUR = {
	ja: "ぼかしは、ユーザーが実際に見ている場所と関係なく視界の一部をぼかします。",
	en: "Blur softens parts of the view regardless of where the user is actually looking.",
};
const DISTORTION = {
	ja: "視界全体を突然ずらしたり、波打たせたりします。",
	en: "It suddenly shifts or ripples the whole view.",
};
const SCREEN_PATTERN = {
	ja: "画面に固定された模様は、顔に貼り付いているように見えます。",
	en: "A pattern fixed to the display looks as if it were stuck to the face.",
};

/** @react-three/postprocessing の効果のうち、ヘッドセットでは不快感につながりやすいもの。 */
const DISORIENTING_R3F_EFFECTS: Record<string, { ja: string; en: string }> = {
	DepthOfField: BLUR,
	Autofocus: BLUR,
	TiltShift: BLUR,
	TiltShift2: BLUR,
	Glitch: DISTORTION,
	ShockWave: DISTORTION,
	WaterEffect: DISTORTION,
	ChromaticAberration: {
		ja: "色ずれは、視界の周辺の輪郭をにじませます。",
		en: "Chromatic aberration smears edges towards the periphery of the view.",
	},
	Noise: SCREEN_PATTERN,
	Scanline: SCREEN_PATTERN,
	DotScreen: SCREEN_PATTERN,
	Grid: SCREEN_PATTERN,
	ASCII: SCREEN_PATTERN,
	Pixelation: {
		ja: "ピクセル化は、頭を動かすたびに視界全体をちらつかせます。",
		en: "Pixelation makes the whole view flicker every time the head moves.",
	},
};

const disorientingPostEffects = defineRule(
	{
		id: "comfort/disorienting-post-effects",
		category: "comfort",
		severity: "warning",
		title: l("視界全体を加工する効果をXRで使っていない", "No full-view effects are applied in XR"),
		description: l(
			"ぼけ、残像、グリッチ、フィルムノイズのように視界全体を加工する効果は、通常の画面では演出になりますが、視界を覆うヘッドセットでは頭の動きと映像のずれとして感じられ、酔いや強い違和感につながります。",
			"Effects that process the whole view (blur, afterimages, glitches, film grain) work as style on a flat screen. In a headset that fills the view, they are perceived as a mismatch between head motion and image, causing sickness and strong discomfort.",
		),
		references: [BUDGET_REFERENCES.metaComfort],
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		let found = false;

		// @react-three/postprocessing: <EffectComposer> の子として書いた効果
		for (const file of project.files) {
			const elements = file.jsxElements(
				(name, source) =>
					source !== null &&
					isReactPostprocessingSource(source) &&
					name in DISORIENTING_R3F_EFFECTS,
			);
			const reportedEffects = new Set<string>();
			for (const element of elements) {
				const name = file.componentOf(element).name;
				const reason = DISORIENTING_R3F_EFFECTS[name];
				if (!reason || reportedEffects.has(name)) continue;
				found = true;
				if (project.r3f.guardedForSession(file, element)) continue;
				reportedEffects.add(name);
				report({
					file,
					node: element.openingElement,
					message: l(
						`<${name}> を使っています。${reason.ja}XRでは酔いや強い違和感の原因になります。`,
						`<${name}> is used. ${reason.en} In XR this causes sickness and strong discomfort.`,
					),
					hint: l(
						'XRセッション中は、この効果を表示しないようにしてください（セッションがないときだけ描画する、<IfInSessionMode deny={["immersive-vr", "immersive-ar"]}> で囲む、など）。',
						'Do not render this effect during XR sessions (render it only when there is no session, or wrap it in <IfInSessionMode deny={["immersive-vr", "immersive-ar"]}>).',
					),
					data: { effect: name },
				});
			}
		}

		for (const file of project.files) {
			if (/isPresenting/.test(file.text)) continue;
			for (const binding of file.imports.values()) {
				const reason = DISORIENTING_EFFECTS[binding.imported];
				if (!reason) continue;
				found = true;
				report({
					file,
					node: binding.node,
					message: l(
						`${binding.imported} を使っています。${reason.ja}XRでは酔いや強い違和感の原因になります。`,
						`${binding.imported} is used. ${reason.en} In XR this causes sickness and strong discomfort.`,
					),
					hint: l(
						"XRセッション中（renderer.xr.isPresenting が true の間）は、この効果を無効にしてください。",
						"Turn this effect off during XR sessions (while renderer.xr.isPresenting is true).",
					),
					data: { effect: binding.imported },
				});
			}
		}
		if (!found) {
			return l("視界全体を加工する効果を使っていません。", "No full-view effects are used.");
		}
		return undefined;
	},
);

export const comfortRules: SourceRule[] = [
	cameraTransformInXr,
	forcedCameraRotation,
	smoothLocomotion,
	cameraStartPose,
	nearPlane,
	disorientingPostEffects,
];
