import { l } from "../../core/i18n.js";
import { isMember, type Node, pathOf, stringValue, unwrap } from "../ast.js";
import type { FileModel } from "../file-model.js";
import { isReactXrSource, V5_ONLY, V6_ONLY } from "../r3f.js";
import { defineRule, type SourceRule } from "../rule.js";

// ---- compatibility/navigator-xr-unguarded ----

/** `navigator.xr` の有無を確かめているコードがファイル内にあるか。 */
function hasXrGuard(file: FileModel): boolean {
	for (const node of file.nodes("BinaryExpression")) {
		if (
			node.operator === "in" &&
			stringValue(node.left) === "xr" &&
			pathOf(node.right) === "navigator"
		) {
			return true;
		}
	}
	for (const node of file.nodes("OptionalMemberExpression")) {
		const object = pathOf(node.object);
		if (object === "navigator.xr" || object === "navigator") return true;
	}
	for (const node of file.nodes("OptionalCallExpression")) {
		const callee = unwrap(node.callee);
		if (isMember(callee) && pathOf(callee.object) === "navigator.xr") return true;
	}
	for (const node of file.nodes("MemberExpression")) {
		if (pathOf(node) !== "navigator.xr") continue;
		const parent = file.parentOf(node);
		if (!parent) continue;
		switch (parent.type) {
			case "IfStatement":
			case "ConditionalExpression":
				if (parent.test === node) return true;
				break;
			case "LogicalExpression":
			case "UnaryExpression":
				return true;
			case "BinaryExpression":
				if (["===", "!==", "==", "!="].includes(parent.operator)) return true;
				break;
			default:
				break;
		}
	}
	return false;
}

function insideTry(file: FileModel, node: Node): boolean {
	let child: Node = node;
	for (const ancestor of file.ancestorsOf(node)) {
		if (ancestor.type === "TryStatement" && ancestor.block === child) return true;
		child = ancestor;
	}
	return false;
}

const navigatorXrUnguarded = defineRule(
	{
		id: "compatibility/navigator-xr-unguarded",
		category: "compatibility",
		severity: "warning",
		title: l("navigator.xr の有無を確かめてから使っている", "navigator.xr is checked before use"),
		description: l(
			"WebXRに対応していないブラウザーでは navigator.xr が存在しません。確認せずに navigator.xr.isSessionSupported() などを呼ぶと例外になり、通常表示の画面まで動かなくなります。",
			"navigator.xr does not exist in browsers without WebXR. Calling navigator.xr.isSessionSupported() without a check throws, which can break the non-XR page as well.",
		),
	},
	({ project, report }) => {
		let accessed = false;
		for (const file of project.files) {
			const accesses = file
				.nodes("MemberExpression")
				.filter(
					(node) =>
						pathOf(node.object) === "navigator.xr" &&
						unwrap(node.object)?.type === "MemberExpression",
				);
			if (accesses.length === 0) continue;
			accessed = true;
			if (hasXrGuard(file)) continue;
			const unguarded = accesses.find((node) => !insideTry(file, node));
			if (!unguarded) continue;
			report({
				file,
				node: unguarded,
				message: l(
					"navigator.xr の有無を確かめずに使っています。WebXR非対応のブラウザーでは例外になります。",
					"navigator.xr is used without checking that it exists. This throws in browsers without WebXR.",
				),
				hint: l(
					'`if ("xr" in navigator)` で囲むか、`navigator.xr?.` を使い、非対応時の表示を用意してください。',
					'Wrap it in `if ("xr" in navigator)` or use `navigator.xr?.`, and provide a fallback for unsupported browsers.',
				),
			});
		}
		if (!accessed)
			return l("navigator.xr を直接使っていません。", "navigator.xr is not used directly.");
		return undefined;
	},
);

// ---- compatibility/webvr-legacy ----

const webvrLegacy = defineRule(
	{
		id: "compatibility/webvr-legacy",
		category: "compatibility",
		severity: "error",
		title: l("廃止されたWebVR APIを使っていない", "No removed WebVR APIs are used"),
		description: l(
			"WebVR（navigator.getVRDisplays、renderer.vr、WEBVR.createButton）は廃止され、現在のブラウザーとThree.jsでは動きません。WebXR（renderer.xr、VRButton）へ移行する必要があります。",
			"WebVR (navigator.getVRDisplays, renderer.vr, WEBVR.createButton) has been removed and no longer works in current browsers or Three.js. The code must move to WebXR (renderer.xr, VRButton).",
		),
	},
	({ project, report }) => {
		for (const file of project.files) {
			const reported = new Set<string>();
			const once = (
				kind: string,
				node: Node,
				ja: string,
				en: string,
				hintJa: string,
				hintEn: string,
			) => {
				if (reported.has(kind)) return;
				reported.add(kind);
				report({ file, node, message: l(ja, en), hint: l(hintJa, hintEn) });
			};
			for (const node of file.nodes("MemberExpression")) {
				const path = pathOf(node);
				if (path === null) continue;
				if (/(^|\.)(renderer|gl)\.vr$/i.test(path) || /(^|\.)vr\.enabled$/.test(path)) {
					once(
						"renderer.vr",
						node,
						"renderer.vr は廃止されています。",
						"renderer.vr has been removed.",
						"renderer.xr に置き換えてください。",
						"Use renderer.xr instead.",
					);
				} else if (path === "navigator.getVRDisplays") {
					once(
						"getVRDisplays",
						node,
						"navigator.getVRDisplays はWebVRのAPIで、現在のブラウザーにはありません。",
						"navigator.getVRDisplays is a WebVR API that current browsers no longer provide.",
						"navigator.xr.isSessionSupported() と requestSession() に置き換えてください。",
						"Use navigator.xr.isSessionSupported() and requestSession() instead.",
					);
				}
			}
			for (const call of file.callsTo((name) => name === "WEBVR.createButton")) {
				once(
					"WEBVR",
					call,
					"WEBVR.createButton は廃止されています。",
					"WEBVR.createButton has been removed.",
					"three/addons/webxr/VRButton.js の VRButton.createButton(renderer) に置き換えてください。",
					"Use VRButton.createButton(renderer) from three/addons/webxr/VRButton.js instead.",
				);
			}
			for (const node of file.nodes("StringLiteral")) {
				if (node.value === "vrdisplaypresentchange" || node.value === "vrdisplayactivate") {
					once(
						"vrdisplay-event",
						node,
						`"${node.value}" はWebVRのイベントで、発火しません。`,
						`"${node.value}" is a WebVR event and never fires.`,
						'renderer.xr の "sessionstart" と "sessionend" に置き換えてください。',
						'Use the "sessionstart" and "sessionend" events of renderer.xr instead.',
					);
				}
			}
		}
		return undefined;
	},
);

// ---- compatibility/react-xr-version ----

const reactXrVersion = defineRule(
	{
		id: "compatibility/react-xr-version",
		category: "compatibility",
		severity: "error",
		r3fOnly: true,
		title: l(
			"@react-three/xr のバージョンと書き方が合っている",
			"The code matches the installed @react-three/xr version",
		),
		description: l(
			"@react-three/xr はv6で作り直され、v5とは書き方が違います。createXRStore や <XROrigin> はv6にしかなく、<Controllers /> や <Hands /> はv5にしかありません。インストールされているバージョンにないAPIを取り込むと、取り込みに失敗するか実行時にエラーになり、XRを開始できません。",
			"@react-three/xr was rewritten in v6 and is written differently from v5. createXRStore and <XROrigin> exist only in v6; <Controllers /> and <Hands /> exist only in v5. Importing an API that the installed version does not have fails at import or at run time, so XR cannot start.",
		),
	},
	({ project, report }) => {
		const r3f = project.r3f;
		if (!r3f.usesReactXr) {
			return l("@react-three/xr を使っていません。", "@react-three/xr is not used.");
		}
		const version = project.environment.reactXrVersion ?? null;
		const major = r3f.installedMajor;
		if (version === null || major === null) {
			return l(
				"インストールされている @react-three/xr のバージョンを確認できません。",
				"The installed version of @react-three/xr could not be determined.",
			);
		}
		const missing = r3f.importSites(isReactXrSource, major >= 6 ? V5_ONLY : V6_ONLY);
		const reported = new Set<string>();
		for (const site of missing) {
			if (reported.has(site.file.path)) continue;
			reported.add(site.file.path);
			const names = [
				...new Set(missing.filter((item) => item.file === site.file).map((item) => item.name)),
			].join(", ");
			report({
				file: site.file,
				node: site.node,
				message:
					major >= 6
						? l(
								`@react-three/xr ${version} には ${names} がありません（v5のAPIです）。取り込みに失敗するか実行時にエラーになり、XRを開始できません。`,
								`@react-three/xr ${version} does not have ${names} (a v5 API). The import fails or throws at run time, so XR cannot start.`,
							)
						: l(
								`@react-three/xr ${version} には ${names} がありません（v6のAPIです）。取り込みに失敗するか実行時にエラーになり、XRを開始できません。`,
								`@react-three/xr ${version} does not have ${names} (a v6 API). The import fails or throws at run time, so XR cannot start.`,
							),
				hint:
					major >= 6
						? l(
								"v6の書き方に移行してください。createXRStore() でストアを作り、<XR store={store}> に渡します。コントローラーと手は既定で表示されるので、<Controllers /> と <Hands /> は不要です。",
								"Move to the v6 API: create a store with createXRStore() and pass it to <XR store={store}>. Controllers and hands are shown by default, so <Controllers /> and <Hands /> are no longer needed.",
							)
						: l(
								"@react-three/xr を v6 に更新してください。v6は @react-three/fiber v8 以降で動きます。",
								"Update @react-three/xr to v6. It works with @react-three/fiber v8 and later.",
							),
				data: { installed: version, names },
			});
		}
		return undefined;
	},
);

export const compatibilityRules: SourceRule[] = [navigatorXrUnguarded, webvrLegacy, reactXrVersion];
