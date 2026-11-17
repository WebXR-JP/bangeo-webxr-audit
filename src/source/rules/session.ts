import { l } from "../../core/i18n.js";
import type { Fix, L10n } from "../../core/types.js";
import {
	booleanValue,
	type CallLike,
	calleePath,
	type FunctionNode,
	isCall,
	lastSegment,
	methodCall,
	type Node,
	pathOf,
	stringValue,
	unwrap,
} from "../ast.js";
import {
	addOptionalFeature,
	endsWithSemicolon,
	insertAfterStatement,
	removeStatement,
} from "../edits.js";
import type { FileModel } from "../file-model.js";
import { jsxAttribute } from "../jsx.js";
import type { LoopRoot, ProjectModel } from "../project-model.js";
import { defineRule, type SourceRule } from "../rule.js";

export const SKIP_NO_XR: L10n = l(
	"WebXRを使うコードが見つかりません。",
	"No WebXR usage was found.",
);

// ---- session/xr-not-enabled ----

interface RendererConstruction {
	file: FileModel;
	path: string | null;
	statement: Node | null;
}

function rendererConstructions(project: ProjectModel): RendererConstruction[] {
	const out: RendererConstruction[] = [];
	for (const file of project.files) {
		for (const node of file.nodes("NewExpression")) {
			const name = file.className(node);
			if (name === null || !/^(WebGL|WebGPU)Renderer$/.test(name)) continue;
			const parent = file.parentOf(node);
			let path: string | null = null;
			let holder: Node | null = null;
			if (
				parent?.type === "VariableDeclarator" &&
				parent.init === node &&
				parent.id.type === "Identifier"
			) {
				path = parent.id.name;
				holder = file.parentOf(parent);
			} else if (
				parent?.type === "AssignmentExpression" &&
				parent.right === node &&
				parent.operator === "="
			) {
				path = pathOf(parent.left);
				holder = file.parentOf(parent);
			}
			const isStatement =
				holder !== null &&
				(holder.type === "VariableDeclaration" || holder.type === "ExpressionStatement") &&
				file.enclosingStatement(node) === holder;
			out.push({ file, path, statement: isStatement ? holder : null });
		}
	}
	return out;
}

function enableXrFix(project: ProjectModel): Fix | null {
	const constructions = rendererConstructions(project);
	if (constructions.length !== 1) return null;
	const only = constructions[0];
	if (!only || only.path === null || only.statement === null) return null;
	const semicolon = endsWithSemicolon(only.file, only.statement) ? ";" : "";
	return {
		description: l(
			`レンダラーの生成直後に ${only.path}.xr.enabled = true を追加する`,
			`Add ${only.path}.xr.enabled = true right after the renderer is created`,
		),
		edits: [
			insertAfterStatement(only.file, only.statement, `${only.path}.xr.enabled = true${semicolon}`),
		],
	};
}

const xrNotEnabled = defineRule(
	{
		id: "session/xr-not-enabled",
		category: "session",
		severity: "error",
		title: l("renderer.xr.enabled を有効にしている", "renderer.xr.enabled is turned on"),
		description: l(
			"VRButtonなどでセッションを開始しても、renderer.xr.enabled が true でなければThree.jsはXR用のカメラに切り替えず、ヘッドセットに正しく描画されません。",
			"Even when a session is started with VRButton or similar, Three.js does not switch to the XR camera unless renderer.xr.enabled is true, so nothing renders correctly in the headset.",
		),
		r3f: {
			title: l(
				"<XR> でXRセッションをCanvasにつないでいる",
				"<XR> connects the XR session to the Canvas",
			),
			description: l(
				"React Three Fiberは、セッションが始まると renderer.xr.enabled と描画ループを自動で切り替えるので、自分で有効にする必要はありません。そのかわり @react-three/xr では、<Canvas> の中に <XR> を置いてセッションをThree.jsにつなぎます。<XR> がないと、セッションを開始できないか、開始しても何も描画されません。",
				"React Three Fiber turns on renderer.xr.enabled and switches the render loop by itself when a session starts, so there is nothing to enable by hand. In exchange, @react-three/xr needs an <XR> element inside <Canvas> to connect the session to Three.js. Without <XR>, the session either cannot start or starts with nothing rendered.",
			),
		},
	},
	({ project, report }) => {
		const r3f = project.r3f;
		const sites: Array<{ file: FileModel; node: Node }> = [
			...project.entries
				.filter(
					(entry) =>
						entry.kind === "VRButton" || entry.kind === "ARButton" || entry.kind === "XRButton",
				)
				.map((entry) => ({ file: entry.file, node: entry.call as Node })),
			...project.setSessionCalls,
		];
		const startsWithReactXr = r3f.usesReactXr && (r3f.entries.length > 0 || r3f.stores.length > 0);
		const first = sites[0];
		if (!first && !startsWithReactXr && r3f.providers.length === 0) {
			return project.usesR3F
				? l(
						"XRセッションを開始するコードも <XR> も見つかりません。",
						"Neither code that starts an XR session nor <XR> was found.",
					)
				: l(
						"Three.jsのXRボタンも renderer.xr.setSession() も使っていません。",
						"Neither a Three.js XR button nor renderer.xr.setSession() is used.",
					);
		}

		// @react-three/xr: セッションをThree.jsにつなぐのは <XR>
		if (startsWithReactXr && r3f.providers.length === 0) {
			const entry = r3f.entries[0];
			const store = r3f.stores[0];
			const site = entry
				? { file: entry.file, node: entry.node }
				: store
					? { file: store.file, node: store.call as Node }
					: null;
			if (site) {
				report({
					file: site.file,
					node: site.node,
					message:
						r3f.api === "v5"
							? l(
									"XRセッションを開始するコードはありますが、<Canvas> の中に <XR> が見つかりません。セッションは始まっても、Three.jsのレンダラーに渡されないため、ヘッドセットには何も描画されません。",
									"The code starts an XR session, but no <XR> was found inside <Canvas>. The session may start, but it is never handed to the Three.js renderer, so nothing is drawn in the headset.",
								)
							: l(
									'XRセッションを開始するコードはありますが、<Canvas> の中に <XR store={...}> が見つかりません。ストアがThree.jsにつながらないため、store.enterVR() は "not connected to three.js" というエラーで失敗します。',
									'The code starts an XR session, but no <XR store={...}> was found inside <Canvas>. The store is never connected to Three.js, so store.enterVR() fails with "not connected to three.js".',
								),
					hint: l(
						"<Canvas> の直下に <XR store={store}> を置き、シーンの中身をその子にしてください。",
						"Put <XR store={store}> directly inside <Canvas> and make the scene content its children.",
					),
				});
			}
		} else if (r3f.api === "v6") {
			for (const provider of r3f.providers) {
				if (provider.hasStore || provider.hasSpread || !provider.fromLibrary) continue;
				report({
					file: provider.file,
					node: provider.element.openingElement,
					message: l(
						"<XR> に store を渡していません。@react-three/xr v6 の <XR> は、createXRStore() で作ったストアを受け取らないと動きません。",
						"<XR> is used without a store. In @react-three/xr v6, <XR> does not work unless it receives a store created with createXRStore().",
					),
					hint: l(
						"const store = createXRStore() を用意し、<XR store={store}> のように渡してください。",
						"Create one with const store = createXRStore() and pass it as <XR store={store}>.",
					),
				});
			}
		}

		// React Three Fiberは、セッションの開始に合わせて xr.enabled を自分で切り替える
		if (!first || project.xrEnabled || project.rendererManagedByR3F) return undefined;
		report({
			file: first.file,
			node: first.node,
			message: l(
				"XRセッションを開始するコードはありますが、renderer.xr.enabled = true が見つかりません。このままではヘッドセットに正しく描画されません。",
				"The code starts an XR session, but renderer.xr.enabled = true was not found. The scene will not render correctly in the headset.",
			),
			hint: l(
				"レンダラーを生成した直後に renderer.xr.enabled = true を設定してください。",
				"Set renderer.xr.enabled = true right after creating the renderer.",
			),
			fix: enableXrFix(project),
		});
		return undefined;
	},
);

// ---- session/raf-render-loop ----

function guardedByPresenting(file: FileModel, node: Node): boolean {
	for (const ancestor of file.ancestorsOf(node)) {
		if (ancestor.type === "IfStatement" || ancestor.type === "ConditionalExpression") {
			if (/isPresenting/.test(file.textOf(ancestor.test))) return true;
		} else if (ancestor.type === "LogicalExpression") {
			if (/isPresenting/.test(file.textOf(ancestor.left))) return true;
		}
	}
	return false;
}

function isExported(file: FileModel, fn: FunctionNode): boolean {
	for (const node of file.exportNodes.values()) {
		if (node === fn) return true;
		if (node.type === "VariableDeclarator" && unwrap(node.init) === fn) return true;
	}
	for (const local of file.exportLocals.values()) {
		if (file.functionsNamed(local).includes(fn)) return true;
	}
	return false;
}

/** その名前の変数が、atの位置から見える範囲で宣言されているか。 */
function visibleAt(file: FileModel, name: string, at: Node): boolean {
	if (file.imports.has(name)) return true;
	for (const declarator of file.nodes("VariableDeclarator")) {
		if (declarator.id.type !== "Identifier" || declarator.id.name !== name) continue;
		const scope = file.enclosingFunction(declarator);
		if (scope === null || file.contains(scope, at)) return true;
	}
	return false;
}

function rafFix(
	project: ProjectModel,
	root: LoopRoot,
	sites: LoopRoot[],
	renders: Array<{ call: CallLike; file: FileModel }>,
): Fix | null {
	const { fn, file } = root;
	if (fn.async || fn.generator) return null;
	if (sites.some((site) => site.siteFile !== file)) return null;
	if (isExported(file, fn)) return null;
	if (file.calls.some((call) => lastSegment(calleePath(call) ?? "") === "cancelAnimationFrame"))
		return null;

	// 関数の中で自分自身を予約している箇所
	const inner = sites.filter((site) => project.executionOwner(file, site.site) === fn);
	const outer = sites.filter((site) => !inner.includes(site));
	const self = inner[0];
	if (inner.length !== 1 || !self) return null;
	const selfStatement = file.parentOf(self.site);
	if (selfStatement?.type !== "ExpressionStatement") return null;
	if (fn.body.type !== "BlockStatement" || file.parentOf(selfStatement) !== fn.body) return null;

	// ループを最初に起動している箇所
	const directCalls = file.calls.filter((call) => {
		if (sites.some((site) => site.site === call)) return false;
		if (file.contains(fn, call)) return false;
		return project.resolveFunction(file, call.callee)?.fn === fn;
	});
	const kickoffs = [
		...outer.map((site) => ({ call: site.site, viaRaf: true })),
		...directCalls.map((call) => ({ call, viaRaf: false })),
	];
	const kickoff = kickoffs[0];
	if (kickoffs.length !== 1 || !kickoff) return null;
	const kickoffStatement = file.parentOf(kickoff.call);
	if (kickoffStatement?.type !== "ExpressionStatement") return null;
	if (!kickoff.viaRaf && kickoff.call.arguments.length !== 0) return null;

	// 描画に使っているレンダラー
	const rendererPaths = new Set<string>();
	for (const render of renders) {
		const path = pathOf(methodCall(render.call)?.object);
		if (path !== null && render.file === file && project.isRendererPath(path))
			rendererPaths.add(path);
	}
	const rendererPath = [...rendererPaths][0];
	if (rendererPaths.size !== 1 || !rendererPath) return null;
	if (!/^(this\.)?[#\w$]+(\.[#\w$]+)*$/.test(rendererPath)) return null;

	const callback = (self.site.arguments as Node[])[0];
	if (!callback) return null;
	const callbackText = file.textOf(callback);
	const needsThis = rendererPath.startsWith("this.") || /\bthis\b/.test(callbackText);
	if (needsThis) {
		const kickoffClass = file.enclosingClass(kickoff.call);
		if (kickoffClass === null || kickoffClass !== file.enclosingClass(fn)) return null;
	}
	if (!rendererPath.startsWith("this.")) {
		const head = rendererPath.split(".")[0] as string;
		if (!visibleAt(file, head, kickoff.call)) return null;
	}

	const semicolon = endsWithSemicolon(file, kickoffStatement) ? ";" : "";
	return {
		description: l(
			`requestAnimationFrame の自己予約をやめ、${rendererPath}.setAnimationLoop() でループを起動する`,
			`Drop the self-scheduling requestAnimationFrame and start the loop with ${rendererPath}.setAnimationLoop()`,
		),
		edits: [
			removeStatement(file, selfStatement),
			{
				file: file.path,
				start: kickoffStatement.start ?? 0,
				end: kickoffStatement.end ?? 0,
				text: `${rendererPath}.setAnimationLoop(${callbackText})${semicolon}`,
			},
		],
	};
}

const rafRenderLoop = defineRule(
	{
		id: "session/raf-render-loop",
		category: "session",
		severity: "error",
		title: l(
			"描画ループが renderer.setAnimationLoop で回っている",
			"The render loop uses renderer.setAnimationLoop",
		),
		description: l(
			"没入型セッション中のフレームはXRSessionから届きます。window.requestAnimationFrame で回す描画ループはヘッドセットのフレームと同期せず、セッション中は止まるか、姿勢が更新されないまま描画されます。renderer.setAnimationLoop は通常表示とXRの両方を扱います。",
			"During an immersive session, frames come from the XRSession. A render loop driven by window.requestAnimationFrame is not synchronised with the headset: it stalls or renders with a stale pose. renderer.setAnimationLoop handles both normal and XR rendering.",
		),
		r3f: {
			title: l(
				"描画ループをReact Three Fiberに任せている",
				"The render loop is left to React Three Fiber",
			),
			description: l(
				'React Three Fiberは、XRセッション中はXRのフレームに合わせて useFrame と描画を実行します。frameloop="never" にして自分で描画を進める構成や、window.requestAnimationFrame で別に回す描画ループは、セッション中に止まります。',
				'During an XR session, React Three Fiber runs useFrame and rendering on XR frames. A Canvas with frameloop="never" that advances rendering by hand, or a separate render loop on window.requestAnimationFrame, stops during the session.',
			),
		},
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		for (const { file, element } of project.r3f.canvases) {
			const frameloop = jsxAttribute(element, "frameloop");
			if (!frameloop || stringValue(frameloop.value) !== "never") continue;
			report({
				file,
				node: frameloop.node,
				message: l(
					'<Canvas frameloop="never"> は、XRセッション中のフレームを描画しません。React Three Fiberは frameloop が "never" のとき、XRのフレームが届いても何も実行しないため、ヘッドセットの映像が更新されません。',
					'<Canvas frameloop="never"> does not render frames during an XR session. With frameloop set to "never", React Three Fiber does nothing when an XR frame arrives, so the image in the headset is never updated.',
				),
				hint: l(
					'frameloop を "always"（既定）か "demand" にしてください。XRセッション中は、どちらでも毎フレーム描画されます。',
					'Use frameloop "always" (the default) or "demand". Both render every frame during an XR session.',
				),
			});
		}
		const roots = project.loopRoots.filter((root) => root.kind === "raf");
		const seen = new Set<FunctionNode>();
		for (const root of roots) {
			if (seen.has(root.fn)) continue;
			seen.add(root.fn);
			const renders = project
				.reachableFrom({ fn: root.fn, file: root.file })
				.flatMap((target) =>
					project.renderCallsIn(target).map((call) => ({ call, file: target.file })),
				)
				// XRをR3Fだけで扱う構成では、自分で作った別のレンダラー（プレビュー用など）のループは対象外
				.filter(
					(render) =>
						!(
							project.xrOnlyOnR3F &&
							project.isStandaloneRenderTarget(pathOf(methodCall(render.call)?.object))
						),
				);
			if (renders.length === 0) continue;
			const sites = roots.filter((candidate) => candidate.fn === root.fn);
			if (sites.every((site) => guardedByPresenting(site.siteFile, site.site))) continue;
			const shown =
				sites.find((site) => project.executionOwner(site.siteFile, site.site) === root.fn) ?? root;
			report({
				file: shown.siteFile,
				node: shown.site,
				message: l(
					"描画ループを window.requestAnimationFrame で回しています。XRセッション中はヘッドセットのフレームと同期せず、映像が止まるか正しく更新されません。",
					"The render loop is driven by window.requestAnimationFrame. During an XR session it is not synchronised with the headset, so the image stalls or is not updated correctly.",
				),
				hint: l(
					"ループ関数から requestAnimationFrame の呼び出しを外し、renderer.setAnimationLoop(関数) で起動してください。",
					"Remove the requestAnimationFrame call from the loop function and start it with renderer.setAnimationLoop(fn).",
				),
				fix: rafFix(project, root, sites, renders),
			});
		}
		return undefined;
	},
);

// ---- session/reference-space-feature ----

/** 参照空間のうち、セッション開始時に機能として要求しておく必要があるもの。 */
const FEATURE_SPACES = new Set(["local-floor", "bounded-floor", "unbounded"]);

const referenceSpaceFeature = defineRule(
	{
		id: "session/reference-space-feature",
		category: "session",
		severity: "error",
		title: l(
			"参照空間に必要な機能をセッション開始時に要求している",
			"The session requests the feature its reference space needs",
		),
		description: l(
			"Three.jsは既定で local-floor の参照空間を要求します。local-floor・bounded-floor・unbounded は requestSession の requiredFeatures か optionalFeatures に含めていないと取得に失敗し、セッションを開始できません。VRButtonなどは自動で含めますが、自分で requestSession を呼ぶ場合は指定が必要です。",
			"Three.js asks for a local-floor reference space by default. local-floor, bounded-floor and unbounded must be listed in requiredFeatures or optionalFeatures of requestSession, otherwise the request fails and the session cannot start. VRButton adds them for you; a manual requestSession call must do it itself.",
		),
	},
	({ project, report }) => {
		// @react-three/xr v6: customSessionInit を渡すと、ライブラリが組み立てる要求が丸ごと差し替わる
		const customStores = project.r3f.stores.filter((store) => store.request.custom);
		for (const store of customStores) {
			const request = store.request;
			if (!request.known) continue;
			const type = booleanValue(store.option("bounded")) === true ? "bounded-floor" : "local-floor";
			if (request.features.has(type)) continue;
			report({
				file: store.file,
				node: store.optionSite("customSessionInit"),
				message: l(
					`customSessionInit で "${type}" を要求していません。@react-three/xr は "${type}" の参照空間を使うため、セッションの開始に失敗します。`,
					`customSessionInit does not request "${type}". @react-three/xr uses a "${type}" reference space, so starting the session fails.`,
				),
				hint: l(
					`customSessionInit の optionalFeatures に "${type}" を追加するか、customSessionInit をやめて handTracking などのオプションで機能を指定してください。`,
					`Add "${type}" to optionalFeatures of customSessionInit, or drop customSessionInit and select features with options such as handTracking.`,
				),
			});
		}

		if (project.setSessionCalls.length === 0) {
			if (customStores.length > 0) return undefined;
			return project.r3f.usesReactXr
				? l(
						"セッションの開始を @react-three/xr に任せています（参照空間に必要な機能は自動で要求されます）。",
						"Starting the session is left to @react-three/xr, which requests what the reference space needs.",
					)
				: l(
						"renderer.xr.setSession() を自分で呼んでいません（Three.jsのXRボタンが処理します）。",
						"renderer.xr.setSession() is not called manually (the Three.js XR buttons handle it).",
					);
		}
		const entries = project.entries.filter(
			(entry) =>
				(entry.kind === "requestSession" || entry.kind === "offerSession") &&
				entry.modes.some((mode) => mode === "immersive-vr" || mode === "immersive-ar"),
		);
		if (entries.length === 0) {
			if (customStores.length > 0) return undefined;
			return l(
				"没入型セッションを requestSession で開始していません。",
				"No immersive session is started with requestSession.",
			);
		}
		const needed = [...project.referenceSpaceTypes].filter((type) => FEATURE_SPACES.has(type));
		for (const entry of entries) {
			if (!entry.init.known) continue;
			for (const type of needed) {
				if (entry.init.required.includes(type) || entry.init.optional.includes(type)) continue;
				const edits = addOptionalFeature(entry.file, entry.call, 1, type, entry.init.object);
				report({
					file: entry.file,
					node: entry.call,
					message: l(
						`requestSession で "${type}" を要求していません。Three.jsは "${type}" の参照空間を取得しようとするため、セッションの開始に失敗します。`,
						`requestSession does not request "${type}". Three.js will ask for a "${type}" reference space, so starting the session fails.`,
					),
					hint: l(
						`optionalFeatures に "${type}" を追加してください。別の参照空間を使うなら renderer.xr.setReferenceSpaceType() で指定します。`,
						`Add "${type}" to optionalFeatures, or pick another reference space with renderer.xr.setReferenceSpaceType().`,
					),
					fix: edits
						? {
								description: l(
									`optionalFeatures に "${type}" を追加する`,
									`Add "${type}" to optionalFeatures`,
								),
								edits,
							}
						: null,
				});
			}
		}
		return undefined;
	},
);

// ---- session/request-without-user-activation ----

const PASS_THROUGH_CALLBACKS = new Set([
	"then",
	"catch",
	"finally",
	"setTimeout",
	"setInterval",
	"requestAnimationFrame",
	"queueMicrotask",
]);
const NON_GESTURE_EVENTS = new Set([
	"load",
	"DOMContentLoaded",
	"pageshow",
	"readystatechange",
	"resize",
]);

/** ユーザー操作を経ずに、ページ読み込みの流れでそのまま実行される位置か。 */
function runsWithoutUserActivation(file: FileModel, call: Node): boolean {
	let node: Node = call;
	for (;;) {
		const fn = file.enclosingFunction(node);
		if (!fn) return true;
		if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
		const parent = file.parentOf(fn);
		if (!parent) return false;
		if (isCall(parent)) {
			if (unwrap(parent.callee) === fn) {
				node = parent;
				continue;
			}
			if (!(parent.arguments as Node[]).includes(fn)) return false;
			const name = methodCall(parent)?.name ?? lastSegment(calleePath(parent) ?? "");
			if (PASS_THROUGH_CALLBACKS.has(name)) {
				node = parent;
				continue;
			}
			if (name === "addEventListener") {
				const type = stringValue((parent.arguments as Node[])[0]);
				if (type !== null && NON_GESTURE_EVENTS.has(type)) {
					node = parent;
					continue;
				}
			}
			return false;
		}
		if (parent.type === "AssignmentExpression" && parent.right === fn) {
			const target = pathOf(parent.left);
			if (target !== null && lastSegment(target) === "onload") {
				node = parent;
				continue;
			}
		}
		return false;
	}
}

const EFFECT_HOOKS = new Set(["useEffect", "useLayoutEffect", "useInsertionEffect"]);

/**
 * Reactのコンポーネントで、ユーザー操作を経ずに実行される位置か。
 * モジュールの直下と、useEffect などの中（画面に表示された直後に走る）が当てはまる。
 */
function runsOnMount(file: FileModel, call: Node): boolean {
	let node: Node = call;
	for (;;) {
		const fn = file.enclosingFunction(node);
		if (!fn) return true;
		const parent = file.parentOf(fn);
		if (!isCall(parent)) return false;
		if (unwrap(parent.callee) === fn) {
			node = parent;
			continue;
		}
		if (!(parent.arguments as Node[]).includes(fn)) return false;
		const name = methodCall(parent)?.name ?? lastSegment(calleePath(parent) ?? "");
		if (EFFECT_HOOKS.has(name)) return true;
		if (!PASS_THROUGH_CALLBACKS.has(name)) return false;
		node = parent;
	}
}

const requestWithoutUserActivation = defineRule(
	{
		id: "session/request-without-user-activation",
		category: "session",
		severity: "error",
		title: l(
			"没入型セッションをユーザー操作から開始している",
			"Immersive sessions are started from a user gesture",
		),
		description: l(
			"immersive-vr と immersive-ar の requestSession は、クリックなどのユーザー操作の中で呼ばないと拒否されます。ページ読み込み時に直接呼ぶコードは動きません。",
			"requestSession for immersive-vr and immersive-ar is rejected unless it is called from a user gesture such as a click. Calling it directly on page load does not work.",
		),
		r3f: {
			description: l(
				"没入型のセッションは、クリックなどのユーザー操作の中で開始しないとブラウザーに拒否されます。store.enterVR() や store.enterAR() を useEffect の中やコンポーネントの読み込み時に呼ぶコードは動きません。",
				"The browser rejects an immersive session unless it is started from a user gesture such as a click. Calling store.enterVR() or store.enterAR() inside useEffect or while a component loads does not work.",
			),
		},
	},
	({ project, report }) => {
		const requests = project.entries.filter(
			(entry) => entry.kind === "requestSession" && !entry.modes.includes("inline"),
		);
		// @react-three/xr: store.enterVR() などの呼び出し（ボタンのコンポーネントはクリックで動くので除く）
		const enters = project.r3f.entries.filter(
			(entry) => isCall(entry.node) && !entry.modes.includes("inline"),
		);
		if (requests.length === 0 && enters.length === 0) {
			return project.r3f.usesReactXr
				? l(
						"store.enterVR() などを自分で呼んでいません。",
						"store.enterVR() and similar calls are not made manually.",
					)
				: l("requestSession を自分で呼んでいません。", "requestSession is not called manually.");
		}
		for (const entry of enters) {
			if (!runsOnMount(entry.file, entry.node)) continue;
			const name =
				entry.kind === "startSession" || entry.kind === "toggleSession"
					? `${entry.kind}()`
					: `store.${entry.kind}()`;
			report({
				file: entry.file,
				node: entry.node,
				message: l(
					`${name} を、ユーザー操作を待たずに呼んでいます（読み込み時、または useEffect の中）。ユーザー操作がないため、ブラウザーに拒否されます。`,
					`${name} is called without waiting for a user gesture (on load or inside useEffect). With no user gesture, the browser rejects it.`,
				),
				hint: l(
					"<button onClick={() => store.enterVR()}> のように、クリックなどのイベントハンドラーの中で呼んでください。",
					"Call it from an event handler such as <button onClick={() => store.enterVR()}>.",
				),
			});
		}
		for (const entry of requests) {
			if (!runsWithoutUserActivation(entry.file, entry.call)) continue;
			report({
				file: entry.file,
				node: entry.call,
				message: l(
					"requestSession をページ読み込みの流れでそのまま呼んでいます。ユーザー操作がないため、ブラウザーに拒否されます。",
					"requestSession is called directly as the page loads. With no user gesture, the browser rejects it.",
				),
				hint: l(
					"ボタンのクリックなど、ユーザー操作のイベントハンドラーの中で呼んでください。",
					"Call it inside the handler of a user gesture such as a button click.",
				),
			});
		}
		return undefined;
	},
);

// ---- session/no-entry-point ----

const noEntryPoint = defineRule(
	{
		id: "session/no-entry-point",
		category: "session",
		severity: "warning",
		title: l("XRセッションへの入り口がある", "There is a way to enter the XR session"),
		description: l(
			"renderer.xr.enabled を有効にしても、セッションを開始するボタンや requestSession がなければユーザーはXRに入れません。",
			"Enabling renderer.xr.enabled is not enough: without a button or a requestSession call, users cannot enter XR.",
		),
		r3f: {
			description: l(
				"<XR> を置いても、セッションを開始するボタンがなければユーザーはXRに入れません。@react-three/xr v6 では、store.enterVR() や store.enterAR() を呼ぶボタンを自分で用意します。",
				"Placing <XR> is not enough: without a button that starts a session, users cannot enter XR. With @react-three/xr v6 you provide the button yourself and call store.enterVR() or store.enterAR().",
			),
		},
	},
	({ project, report }) => {
		const site = project.xrEnabledSites[0];
		const provider = project.r3f.providers[0];
		if (!site && !provider)
			return project.usesR3F
				? l("<XR> を使っていません。", "<XR> is not used.")
				: l("renderer.xr.enabled を有効にしていません。", "renderer.xr.enabled is not turned on.");
		if (provider) {
			// xr-gatekeeper のように、入り口を自前で持つ別のライブラリ
			const otherLibraries = project.entryLibraries.filter(
				(source) => !/^@(react-three|pmndrs)\/xr/.test(source),
			);
			const hasEntry =
				project.r3f.entries.length > 0 ||
				project.entries.length > 0 ||
				project.setSessionCalls.length > 0 ||
				otherLibraries.length > 0;
			if (!hasEntry) {
				const offers = project.r3f.stores.some(
					(store) => booleanValue(store.option("offerSession")) !== false,
				);
				report({
					file: provider.file,
					node: provider.element.openingElement,
					message: offers
						? l(
								"<XR> はありますが、XRセッションを開始するコード（store.enterVR()、store.enterAR() など）が見つかりません。ブラウザーが自分で入り口を出す環境（offerSession に対応したブラウザー）以外では、XRに入れません。",
								"<XR> is present, but no code that starts an XR session was found (store.enterVR(), store.enterAR() and so on). Outside browsers that show their own entry (those supporting offerSession), users cannot enter XR.",
							)
						: l(
								"<XR> はありますが、XRセッションを開始するコード（store.enterVR()、store.enterAR() など）が見つかりません。ユーザーはXRに入れません。",
								"<XR> is present, but no code that starts an XR session was found (store.enterVR(), store.enterAR() and so on). Users cannot enter XR.",
							),
					hint: l(
						"<button onClick={() => store.enterVR()}>VRで見る</button> のようなボタンを、<Canvas> の外に置いてください。",
						"Add a button such as <button onClick={() => store.enterVR()}>Enter VR</button> outside <Canvas>.",
					),
				});
			}
		}
		if (!site || project.hasEntry) return undefined;
		report({
			file: site.file,
			node: site.node,
			message: l(
				"renderer.xr.enabled を有効にしていますが、XRセッションを開始するコード（VRButton・ARButton・XRButton・requestSession）が見つかりません。",
				"renderer.xr.enabled is on, but no code that starts an XR session was found (VRButton, ARButton, XRButton or requestSession).",
			),
			hint: l(
				"document.body.appendChild(VRButton.createButton(renderer)) などで入り口を用意してください。",
				"Add an entry point, for example document.body.appendChild(VRButton.createButton(renderer)).",
			),
		});
		return undefined;
	},
);

export const sessionRules: SourceRule[] = [
	xrNotEnabled,
	rafRenderLoop,
	referenceSpaceFeature,
	requestWithoutUserActivation,
	noEntryPoint,
];
