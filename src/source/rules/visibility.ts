import { l } from "../../core/i18n.js";
import { type Node, numberValue, unwrap } from "../ast.js";
import { isThreeSource } from "../file-model.js";
import { jsxAttribute } from "../jsx.js";
import { ProjectModel } from "../project-model.js";
import { isDreiSource, storeFramebufferScale } from "../r3f.js";
import { defineRule, type SourceRule } from "../rule.js";
import { SKIP_NO_XR } from "./session.js";

// ---- visibility/antialias ----

const antialias = defineRule(
	{
		id: "visibility/antialias",
		category: "visibility",
		severity: "warning",
		title: l("XRの描画でアンチエイリアスが有効", "Antialiasing is enabled for XR rendering"),
		description: l(
			"Three.jsはWebGLコンテキストの antialias の設定を、XR用の描画先のマルチサンプリングにもそのまま使います。無効のままだと輪郭のギザギザやちらつきがヘッドセットでは強く目立ちます。",
			"Three.js reuses the antialias setting of the WebGL context for multisampling of the XR render target. Without it, jagged and shimmering edges are very noticeable in a headset.",
		),
		r3f: {
			description: l(
				"React Three Fiberは既定でアンチエイリアスを有効にします。Three.jsはこの設定をXR用の描画先のマルチサンプリングにもそのまま使うため、<Canvas gl={{ antialias: false }}> で無効にすると、輪郭のギザギザやちらつきがヘッドセットでは強く目立ちます。",
				"React Three Fiber enables antialiasing by default. Three.js reuses the setting for multisampling of the XR render target, so turning it off with <Canvas gl={{ antialias: false }}> makes jagged and shimmering edges very noticeable in a headset.",
			),
		},
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		const usesComposer = project.files.some((file) =>
			[...file.imports.values()].some((binding) => binding.imported === "EffectComposer"),
		);
		if (usesComposer) {
			return l(
				"EffectComposer を使っているため、レンダラーの antialias では判断できません。",
				"EffectComposer is used, so the renderer's antialias flag alone does not decide the result.",
			);
		}
		let found = false;
		// React Three Fiber: レンダラーは <Canvas> が作る（既定で antialias: true）
		for (const { file, element } of project.r3f.canvases) {
			found = true;
			if (project.r3f.canvasAntialias(element) !== false) continue;
			report({
				file,
				node: jsxAttribute(element, "gl")?.node ?? element.openingElement,
				message: l(
					"<Canvas> の gl で antialias を無効にしています。XRでは輪郭のギザギザやちらつきが目立ちます。",
					"antialias is turned off in the gl prop of <Canvas>. Jagged, shimmering edges will be noticeable in XR.",
				),
				hint: l(
					"gl から antialias: false を外してください。React Three Fiberの既定は有効です。",
					"Remove antialias: false from gl. React Three Fiber enables it by default.",
				),
			});
		}
		for (const file of project.files) {
			// XRをR3Fだけで扱う構成では、自分で作った別のレンダラーはXRの描画に使われない
			if (project.xrOnlyOnR3F) break;
			for (const node of file.nodes("NewExpression")) {
				const name = file.className(node);
				if (name === null || !/^(WebGL|WebGPU)Renderer$/.test(name)) continue;
				found = true;
				const argument = unwrap((node.arguments as Node[])[0]);
				let enabled: boolean | null | undefined;
				if (!argument) {
					enabled = undefined;
				} else if (argument.type === "ObjectExpression") {
					enabled = ProjectModel.readBoolean(argument, "antialias");
					if (argument.properties.some((property) => property.type === "SpreadElement"))
						enabled = null;
				} else {
					enabled = null;
				}
				// undefined: 指定なし（既定は無効） / false: 明示的に無効 / null: 静的に判断できない
				if (enabled === true || enabled === null) continue;
				report({
					file,
					node,
					message: l(
						`${name} の antialias が有効になっていません。XRでは輪郭のギザギザやちらつきが目立ちます。`,
						`antialias is not enabled on ${name}. Jagged, shimmering edges will be noticeable in XR.`,
					),
					hint: l(
						`new ${name}({ antialias: true }) を指定してください。`,
						`Pass { antialias: true } to new ${name}().`,
					),
				});
			}
		}
		if (!found)
			return l(
				"レンダラーを生成するコードが見つかりません。",
				"No renderer construction was found.",
			);
		return undefined;
	},
);

// ---- visibility/dom-labels-in-vr ----

const CSS_RENDERERS = new Set([
	"CSS2DRenderer",
	"CSS3DRenderer",
	"CSS2DObject",
	"CSS3DObject",
	"CSS3DSprite",
]);

const domLabelsInVr = defineRule(
	{
		id: "visibility/dom-labels-in-vr",
		category: "visibility",
		severity: "warning",
		title: l(
			"VR中に見えないDOMベースの表示に頼っていない",
			"No DOM-based labels that disappear in VR",
		),
		description: l(
			"CSS2DRenderer と CSS3DRenderer はDOM要素を重ねて表示します。没入型VRではページのDOMは表示されないため、これらで作ったラベルやUIは見えなくなります。",
			"CSS2DRenderer and CSS3DRenderer overlay DOM elements. The page DOM is not shown in immersive VR, so labels and UI built with them disappear.",
		),
		r3f: {
			description: l(
				"@react-three/drei の <Html> は、3D空間の位置に合わせてDOM要素を重ねて表示します。没入型VRではページのDOMは表示されないため、<Html> で作ったラベルやUIは見えなくなります。",
				"<Html> from @react-three/drei overlays DOM elements positioned to match the 3D scene. The page DOM is not shown in immersive VR, so labels and UI built with <Html> disappear.",
			),
		},
	},
	({ project, report }) => {
		if (!project.usesXr) return SKIP_NO_XR;
		if (!project.offersVR)
			return l("没入型VRのセッションを開始していません。", "No immersive VR session is offered.");
		const reportedFiles = new Set<string>();
		for (const { file, element } of project.r3f.elementsFrom(isDreiSource, new Set(["Html"]))) {
			if (reportedFiles.has(file.path) || project.r3f.guardedForSession(file, element)) continue;
			reportedFiles.add(file.path);
			report({
				file,
				node: element.openingElement,
				message: l(
					"@react-three/drei の <Html> を使っています。<Html> はDOM要素を重ねて表示するため、没入型VRでは見えません。",
					"<Html> from @react-three/drei is used. It overlays DOM elements, which are not visible in immersive VR.",
				),
				hint: l(
					"VRでも見せたい文字やUIは、drei の <Text> や @react-three/uikit など、シーン内のオブジェクトで表示してください。通常表示だけで使うなら、XRセッション中は描画しないようにします。",
					"Render text and UI that must be visible in VR as in-scene objects, such as <Text> from drei or @react-three/uikit. If it is desktop-only, do not render it during XR sessions.",
				),
			});
		}
		for (const file of project.files) {
			for (const binding of file.imports.values()) {
				if (!CSS_RENDERERS.has(binding.imported) || !isThreeSource(binding.source)) continue;
				report({
					file,
					node: binding.node,
					message: l(
						`${binding.imported} を使っています。DOM要素による表示は没入型VRでは見えません。`,
						`${binding.imported} is used. DOM-based content is not visible in immersive VR.`,
					),
					hint: l(
						"VRでも見せたい文字やUIは、シーン内のオブジェクト（テクスチャーに描いた板、troika-three-text、three/addons の HTMLMesh など）で表示してください。",
						"Render text and UI that must be visible in VR as in-scene objects (textured planes, troika-three-text, HTMLMesh from three/addons, and so on).",
					),
				});
				break;
			}
		}
		return undefined;
	},
);

// ---- visibility/framebuffer-scale ----

const SCALE_MIN = 0.8;

const framebufferScale = defineRule(
	{
		id: "visibility/framebuffer-scale",
		category: "visibility",
		severity: "warning",
		title: l(
			"XRの描画解像度を下げすぎていない",
			"The XR render resolution is not scaled down too far",
		),
		description: l(
			"renderer.xr.setFramebufferScaleFactor() はXRの描画解像度を倍率で変えます。1未満にすると負荷は下がりますが、映像がぼやけ、小さな文字が読みにくくなります。",
			"renderer.xr.setFramebufferScaleFactor() scales the XR render resolution. Values below 1 reduce load but blur the image and make small text hard to read.",
		),
		r3f: {
			description: l(
				'createXRStore の frameBufferScaling は、XRの描画解像度を倍率で変えます（"low" は0.5倍）。1未満にすると負荷は下がりますが、映像がぼやけ、小さな文字が読みにくくなります。',
				'frameBufferScaling in createXRStore scales the XR render resolution ("low" means 0.5). Values below 1 reduce load but blur the image and make small text hard to read.',
			),
		},
	},
	({ project, report }) => {
		let found = false;
		for (const store of project.r3f.stores) {
			const setting = storeFramebufferScale(store);
			if (!setting) continue;
			found = true;
			if (setting.scale === null || setting.scale >= SCALE_MIN) continue;
			report({
				file: store.file,
				node: store.optionSite("frameBufferScaling"),
				message: l(
					`createXRStore の frameBufferScaling で、XRの描画解像度を ${setting.scale} 倍に下げています。映像がぼやけ、文字が読みにくくなります。`,
					`frameBufferScaling in createXRStore scales the XR render resolution to ${setting.scale}. The image becomes blurry and text harder to read.`,
				),
				hint: l(
					"まずドローコールや三角形数、ライトの数を減らし、それでも足りない場合に限って解像度を下げてください。",
					"Reduce draw calls, triangles and lights first; lower the resolution only if that is not enough.",
				),
				data: { scale: setting.scale },
			});
		}
		for (const file of project.files) {
			for (const call of file.methodCalls("setFramebufferScaleFactor")) {
				found = true;
				const scale = numberValue((call.arguments as Node[])[0]);
				if (scale === null || scale >= SCALE_MIN) continue;
				report({
					file,
					node: call,
					message: l(
						`XRの描画解像度を ${scale} 倍に下げています。映像がぼやけ、文字が読みにくくなります。`,
						`The XR render resolution is scaled to ${scale}. The image becomes blurry and text harder to read.`,
					),
					hint: l(
						"まずドローコールや三角形数、ライトの数を減らし、それでも足りない場合に限って解像度を下げてください。",
						"Reduce draw calls, triangles and lights first; lower the resolution only if that is not enough.",
					),
					data: { scale },
				});
			}
		}
		if (!found) {
			return l("XRの描画解像度の倍率を変えていません。", "The XR render resolution is not scaled.");
		}
		return undefined;
	},
);

export const visibilityRules: SourceRule[] = [antialias, domLabelsInVr, framebufferScale];
