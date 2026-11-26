import { l } from "../../core/i18n.js";
import type { Fix } from "../../core/types.js";
import { type CallLike, lastSegment, methodCall, type Node, pathOf, unwrap } from "../ast.js";
import type { FileModel } from "../file-model.js";
import { insideSessionCheck, promiseUse } from "./match.js";
import { definePitfall } from "./pitfall.js";

/** 自動修正で付ける、待ち時間の上限（ミリ秒）。 */
const WAIT_LIMIT_MS = 500;

/** 名前から、画像ではないと分かる相手（デコーダー、コーデック、プレーヤーなど）。 */
const NOT_AN_IMAGE = /(decoder|codec|reader|parser|player|stream|worker|socket|audio|video|wasm)$/i;

/**
 * 画像ではなく、デコーダーなどの decode() か。
 * TextDecoder や WebCodecs の ImageDecoder にも、引数なしで呼べる decode() がある。
 */
function isDecoder(file: FileModel, receiver: Node): boolean {
	const inner = unwrap(receiver);
	if (!inner || inner.type === "ThisExpression" || inner.type === "Super") return true;
	if (inner.type === "NewExpression") return /Decoder$/.test(file.className(inner) ?? "");
	const path = pathOf(inner);
	if (path === null) return false;
	if (NOT_AN_IMAGE.test(lastSegment(path))) return true;
	return file
		.valuesOf(path)
		.some(
			(value) => value.type === "NewExpression" && /Decoder$/.test(file.className(value) ?? ""),
		);
}

/** decode() の待ちを、タイマーとの競争にする。終わらなくても先へ進む。 */
function limitWait(file: FileModel, call: CallLike): Fix | null {
	if (call.start == null || call.end == null) return null;
	const seconds = WAIT_LIMIT_MS / 1000;
	return {
		description: l(
			`decode() の待ちに上限（${seconds}秒）を付ける`,
			`Cap the wait on decode() at ${seconds} s`,
		),
		edits: [
			{
				file: file.path,
				start: call.start,
				end: call.end,
				text: `Promise.race([${file.textOf(call)}, new Promise((resolve) => setTimeout(resolve, ${WAIT_LIMIT_MS}))])`,
			},
		],
	};
}

export const imageDecodeWait = definePitfall({
	name: "image-decode-wait",
	severity: "error",
	title: l(
		"画像の decode() を、上限なしに待っていない",
		"Image decode() is not waited on without a time limit",
	),
	symptom: l(
		"XRセッションに入ってから読み込んだ画像が、いつまでも表示されません。セッションに入る前に読み込んだ画像は表示され、セッションを使わないふつうのページでも問題なく表示されます。",
		"Images loaded after entering an XR session never appear. Images loaded before entering do appear, and the page works without a session.",
	),
	cause: l(
		"HTMLImageElement.decode() の依頼は、Chromium 138までは、ページ本体が次に描かれるときに送られます。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれないので、decode() が返すPromiseはいつまでも完了しません。完了を待ってから表示する作りだと、画像は出ないままになります。",
		"Up to Chromium 138, a request made with HTMLImageElement.decode() is sent the next time the page itself is drawn. On a standalone headset the page is not drawn during an XR session, so the promise returned by decode() never settles. Code that waits for it before showing the image never shows it.",
	),
	message: l(
		"画像の decode() が終わるのを待っています。Chromium 138までを土台にした単体VRのブラウザー（Picoで確認）では、XRセッション中はこの待ちが終わらず、セッションに入ってから読み込んだ画像が表示されません。",
		"This waits for an image's decode() to finish. In standalone headset browsers built on Chromium 138 or earlier (confirmed on Pico), the wait never ends during an XR session, so images loaded after entering the session are never shown.",
	),
	fix: l(
		"画像を fetch() と createImageBitmap() で読み込んでください（Three.jsなら ImageBitmapLoader）。ページ本体の描画を待たずに展開できます。img要素のまま使う場合は、Promise.race() とタイマーで decode() の待ちに上限を付け、終わらなくても先へ進むようにします。",
		"Load the image with fetch() and createImageBitmap() (ImageBitmapLoader in Three.js), which decodes without waiting for the page to be drawn. If you keep the img element, cap the wait on decode() with Promise.race() and a timer so the code moves on even when it never finishes.",
	),
	autofix: l(
		"decode() の待ちを、0.5秒のタイマーとの Promise.race() に書き換えます。終わらなくても先へ進むようになります。読み込み方は変えないので、展開が間に合わなかった画像は、表示するときに展開されます。",
		"Rewrites the wait on decode() into a Promise.race() against a 0.5 s timer, so the code moves on even if it never finishes. The loading method stays the same, so an image that was not decoded in time is decoded when it is first shown.",
	),
	evidence: {
		level: "device",
		date: "2026-11-25",
		where: l(
			"Picoのブラウザーで、React Three Fiberのワールドを表示して発生しました。fetch と createImageBitmap で読み込むように直し、同じ端末で表示されることを確かめています。Chromiumのソースコードでは、138.0.7204.50 までは decode() の依頼をページ本体の次の描画に載せて送り、139.0.7258.66 からはすぐに送ります（cc/base/features.cc の SendExplicitDecodeRequestsImmediately）。",
			"Seen in the Pico browser showing a React Three Fiber world. After switching to fetch and createImageBitmap, the images appeared on the same device. In the Chromium source, up to 138.0.7204.50 a decode() request rides on the page's next frame; from 139.0.7258.66 it is sent at once (SendExplicitDecodeRequestsImmediately in cc/base/features.cc).",
		),
		reproduce: l(
			"Chromeを --disable-features=SendExplicitDecodeRequestsImmediately --disable-background-timer-throttling を付けて起動し、ページを別のタブの裏に回します（ページ本体が描かれなくなります）。その状態で画像を読み込ませると、decode() が終わらないことを確かめられます。3Dの描画は、タイマーなど、ページ本体の描画に頼らない方法で進めておきます。Chrome 158で試したところ、下の「直す前」は完了せず、「直した後」（ImageBitmapLoader）と、0.5秒の上限を付けた待ちは完了しました（2026-11-26）。",
			"Start Chrome with --disable-features=SendExplicitDecodeRequestsImmediately --disable-background-timer-throttling and put the page behind another tab, so the page itself is no longer drawn. Loading an image in that state shows that decode() never finishes. Keep the 3D rendering going with something that does not depend on page frames, such as a timer. Tried with Chrome 158 on 2026-11-26: the “Before” code below never finished, while the “After” code (ImageBitmapLoader) and a wait capped at 0.5 s did.",
		),
	},
	references: [
		"https://chromium.googlesource.com/chromium/src/+/refs/tags/138.0.7204.50/cc/base/features.cc",
		"https://chromium.googlesource.com/chromium/src/+/refs/tags/139.0.7258.66/cc/base/features.cc",
		"https://chromium.googlesource.com/chromium/src/+/refs/tags/105.0.5195.68/cc/trees/layer_tree_host.cc",
		"https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/decode",
	],
	examples: {
		bad: [
			{
				label: l(
					"読み込んだ画像の decode() を await している",
					"Awaiting decode() of a loaded image",
				),
				code: `
import { SRGBColorSpace, TextureLoader } from "three";

const loader = new TextureLoader();

export async function loadPhoto(url) {
	const texture = await loader.loadAsync(url);
	// 表示の瞬間に引っかからないよう、先に展開しておく
	await texture.image.decode();
	texture.colorSpace = SRGBColorSpace;
	return texture;
}
`,
			},
			{
				label: l(
					"decode() のあとの .then() で表示している",
					"Showing the image in .then() after decode()",
				),
				code: `
import { TextureLoader } from "three";

new TextureLoader().load(url, (texture) => {
	const image = texture.image;
	void (image.decode?.() ?? Promise.resolve())
		.catch(() => {})
		.then(() => show(texture));
});
`,
			},
			{
				label: l(
					"何枚もの decode() を Promise.all でまとめて待っている",
					"Waiting for several decode() calls with Promise.all",
				),
				code: `
import * as THREE from "three";

export async function prepare(images) {
	await Promise.all(images.map((image) => image.decode()));
	return images.map((image) => new THREE.Texture(image));
}
`,
			},
		],
		good: [
			{
				label: l(
					"fetch と createImageBitmap で読み込む（ImageBitmapLoader）",
					"Loading with fetch and createImageBitmap (ImageBitmapLoader)",
				),
				code: `
import { CanvasTexture, ImageBitmapLoader, SRGBColorSpace } from "three";

const loader = new ImageBitmapLoader();
// ImageBitmap には texture.flipY が効かないので、読み込むときに上下を合わせる
loader.setOptions({ imageOrientation: "flipY" });

export async function loadPhoto(url) {
	// 展開は、ページ本体の描画と関係なく進む
	const bitmap = await loader.loadAsync(url);
	const texture = new CanvasTexture(bitmap);
	texture.colorSpace = SRGBColorSpace;
	return texture;
}
`,
			},
			{
				label: l(
					"decode() の待ちに上限を付けている（自動修正の結果）",
					"The wait on decode() has a limit (what the automatic fix writes)",
				),
				code: `
import { SRGBColorSpace, TextureLoader } from "three";

const loader = new TextureLoader();

export async function loadPhoto(url) {
	const texture = await loader.loadAsync(url);
	await Promise.race([texture.image.decode(), new Promise((resolve) => setTimeout(resolve, 500))]);
	texture.colorSpace = SRGBColorSpace;
	return texture;
}
`,
			},
			{
				label: l(
					"変数に入れた decode() を、タイマーと競争させている",
					"A decode() kept in a variable races against a timer",
				),
				code: `
import { TextureLoader } from "three";

new TextureLoader().load(url, (texture) => {
	const image = texture.image;
	const decoded = image.decode ? image.decode().catch(() => {}) : Promise.resolve();
	void Promise.race([decoded, new Promise((resolve) => window.setTimeout(resolve, 500))]).then(
		() => show(texture),
	);
});
`,
			},
			{
				label: l(
					"結果を待たずに、先に展開だけ頼んでいる",
					"Asking for an early decode without waiting for it",
				),
				code: `
import * as THREE from "three";

export function prepare(image) {
	// 間に合わなければ、表示するときに展開される
	image.decode().catch(() => {});
	return new THREE.Texture(image);
}
`,
			},
			{
				label: l(
					"WebCodecs の ImageDecoder（別のAPI）",
					"ImageDecoder from WebCodecs (a different API)",
				),
				code: `
export async function firstFrame(data) {
	const decoder = new ImageDecoder({ data, type: "image/webp" });
	const { image } = await decoder.decode();
	return image;
}
`,
			},
		],
	},
	find({ project, report }) {
		for (const file of project.files) {
			for (const call of file.methodCalls("decode")) {
				// HTMLImageElement.decode() は引数を取らない。TextDecoder などの decode(data) とは別
				if (call.arguments.length > 0) continue;
				const receiver = methodCall(call)?.object;
				if (!receiver || isDecoder(file, receiver)) continue;
				const use = promiseUse(file, call);
				if (use !== "awaited" && use !== "returned") continue;
				if (insideSessionCheck(project, file, call)) continue;
				report({ file, node: call, fix: limitWait(file, call) });
			}
		}
	},
});
