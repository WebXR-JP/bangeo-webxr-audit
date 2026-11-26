# XRセッション中のはまりどころ

<!-- 自動生成したファイルです。直接は編集しません。内容は src/source/pitfalls/ の各ファイルにあり、`pnpm run docs` で作り直します。 -->

ふつうのページでは動くのに、XRセッションに入ると止まる、または表示されない書き方の一覧です。`bangeo webxr audit` がソースコードから見つけます。検査の名前は `pitfall/` で始まります。XRセッションを開始するコードがプロジェクトの中になくても検査します（セッションの開始をプラットフォームが受け持つワールドなど）。

多くは同じ原因で起きます。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれません。そのため、ページ本体の描画に合わせて進む処理は、セッションに入ると止まります。PCで開いたふつうのページでは、ページ本体が描かれ続けるので、同じコードが問題なく動きます。実機でXRセッションに入るまで気づけないのは、このためです。

| 検査 | 重大度 | 症状 | 確かめ方 |
| --- | --- | --- | --- |
| [`pitfall/image-decode-wait`](#pitfallimage-decode-wait) | エラー | XRセッションに入ってから読み込んだ画像が、いつまでも表示されません。 | 実機で確認（2026-11-25） |
| [`pitfall/page-animation-frame`](#pitfallpage-animation-frame) | 警告 | XRセッションに入ると、アニメーションや更新の処理が止まります。 | 資料で確認（2026-11-26） |

## pitfall/image-decode-wait

**画像の decode() を、上限なしに待っていない**

- **重大度**: エラー
- **症状**: XRセッションに入ってから読み込んだ画像が、いつまでも表示されません。セッションに入る前に読み込んだ画像は表示され、セッションを使わないふつうのページでも問題なく表示されます。
- **原因**: HTMLImageElement.decode() の依頼は、Chromium 138までは、ページ本体が次に描かれるときに送られます。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれないので、decode() が返すPromiseはいつまでも完了しません。完了を待ってから表示する作りだと、画像は出ないままになります。
- **直し方**: 画像を fetch() と createImageBitmap() で読み込んでください（Three.jsなら ImageBitmapLoader）。ページ本体の描画を待たずに展開できます。img要素のまま使う場合は、Promise.race() とタイマーで decode() の待ちに上限を付け、終わらなくても先へ進むようにします。
- **自動修正（`bangeo webxr audit --fix`）**: decode() の待ちを、0.5秒のタイマーとの Promise.race() に書き換えます。終わらなくても先へ進むようになります。読み込み方は変えないので、展開が間に合わなかった画像は、表示するときに展開されます。
- **確かめ方**: 実機で確認（2026-11-25）
- **確かめた内容**: Picoのブラウザーで、React Three Fiberのワールドを表示して発生しました。fetch と createImageBitmap で読み込むように直し、同じ端末で表示されることを確かめています。Chromiumのソースコードでは、138.0.7204.50 までは decode() の依頼をページ本体の次の描画に載せて送り、139.0.7258.66 からはすぐに送ります（cc/base/features.cc の SendExplicitDecodeRequestsImmediately）。
- **ヘッドセットなしで再現する**: Chromeを --disable-features=SendExplicitDecodeRequestsImmediately --disable-background-timer-throttling を付けて起動し、ページを別のタブの裏に回します（ページ本体が描かれなくなります）。その状態で画像を読み込ませると、decode() が終わらないことを確かめられます。3Dの描画は、タイマーなど、ページ本体の描画に頼らない方法で進めておきます。Chrome 158で試したところ、下の「直す前」は完了せず、「直した後」（ImageBitmapLoader）と、0.5秒の上限を付けた待ちは完了しました（2026-11-26）。
- **資料**:
  - https://chromium.googlesource.com/chromium/src/+/refs/tags/138.0.7204.50/cc/base/features.cc
  - https://chromium.googlesource.com/chromium/src/+/refs/tags/139.0.7258.66/cc/base/features.cc
  - https://chromium.googlesource.com/chromium/src/+/refs/tags/105.0.5195.68/cc/trees/layer_tree_host.cc
  - https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/decode

### 直す前

読み込んだ画像の decode() を await している

```jsx
import { SRGBColorSpace, TextureLoader } from "three";

const loader = new TextureLoader();

export async function loadPhoto(url) {
	const texture = await loader.loadAsync(url);
	// 表示の瞬間に引っかからないよう、先に展開しておく
	await texture.image.decode();
	texture.colorSpace = SRGBColorSpace;
	return texture;
}
```

### 直した後

fetch と createImageBitmap で読み込む（ImageBitmapLoader）

```jsx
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
```

### ほかに指摘される書き方

decode() のあとの .then() で表示している

```jsx
import { TextureLoader } from "three";

new TextureLoader().load(url, (texture) => {
	const image = texture.image;
	void (image.decode?.() ?? Promise.resolve())
		.catch(() => {})
		.then(() => show(texture));
});
```

何枚もの decode() を Promise.all でまとめて待っている

```jsx
import * as THREE from "three";

export async function prepare(images) {
	await Promise.all(images.map((image) => image.decode()));
	return images.map((image) => new THREE.Texture(image));
}
```

### 指摘されない書き方

decode() の待ちに上限を付けている（自動修正の結果）

```jsx
import { SRGBColorSpace, TextureLoader } from "three";

const loader = new TextureLoader();

export async function loadPhoto(url) {
	const texture = await loader.loadAsync(url);
	await Promise.race([texture.image.decode(), new Promise((resolve) => setTimeout(resolve, 500))]);
	texture.colorSpace = SRGBColorSpace;
	return texture;
}
```

変数に入れた decode() を、タイマーと競争させている

```jsx
import { TextureLoader } from "three";

new TextureLoader().load(url, (texture) => {
	const image = texture.image;
	const decoded = image.decode ? image.decode().catch(() => {}) : Promise.resolve();
	void Promise.race([decoded, new Promise((resolve) => window.setTimeout(resolve, 500))]).then(
		() => show(texture),
	);
});
```

結果を待たずに、先に展開だけ頼んでいる

```jsx
import * as THREE from "three";

export function prepare(image) {
	// 間に合わなければ、表示するときに展開される
	image.decode().catch(() => {});
	return new THREE.Texture(image);
}
```

WebCodecs の ImageDecoder（別のAPI）

```jsx
export async function firstFrame(data) {
	const decoder = new ImageDecoder({ data, type: "image/webp" });
	const { image } = await decoder.decode();
	return image;
}
```

## pitfall/page-animation-frame

**window.requestAnimationFrame に頼らずに処理を進めている**

- **重大度**: 警告
- **症状**: XRセッションに入ると、アニメーションや更新の処理が止まります。次のフレームを待つ処理は、いつまでも先へ進みません。セッションを使わないふつうのページでは動きます。
- **原因**: window.requestAnimationFrame は、ページ本体を描くときに呼ばれます。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれないので、コールバックが呼ばれません。XRセッション中のフレームは XRSession.requestAnimationFrame に届きます。Three.jsの renderer.setAnimationLoop() と、React Three Fiberの useFrame() は、どちらのフレームでも動きます。
- **直し方**: 毎フレームの処理は、XRのフレームでも動く場所に移してください。Three.jsなら renderer.setAnimationLoop() に渡した関数、React Three Fiberなら useFrame() の中です。次のフレームを待つだけの処理は、待ちを外すか、setTimeout() に置き換えます。
- **自動修正（`bangeo webxr audit --fix`）**: ありません。下の「直した後」に合わせて書き直します。
- **確かめ方**: 資料で確認（2026-11-26）
- **確かめた内容**: MDNの XRSession.requestAnimationFrame() に、没入型のセッション中は window.requestAnimationFrame が動く保証はないと書かれています。この項目そのものは実機で確かめていません。同じ原因（ページ本体が描かれない）で起きる pitfall/image-decode-wait は、Picoで確かめています。
- **ヘッドセットなしで再現する**: ページを別のタブの裏に回すと、ページ本体が描かれなくなり、window.requestAnimationFrame は呼ばれなくなります。この状態で、止まる処理がないかをPCで確かめられます。Chrome 158で試したところ、requestAnimationFrame のループは1秒に0回になり、requestAnimationFrame を待つPromiseは完了せず、タイマーで回すループと、タイマーでも完了するようにした待ちは動き続けました（2026-11-26）。
- **資料**:
  - https://developer.mozilla.org/en-US/docs/Web/API/XRSession/requestAnimationFrame

### 直す前

コンポーネントの中で、自前の requestAnimationFrame ループを回している

```jsx
import { useEffect, useRef } from "react";

export function Spinner() {
	const mesh = useRef(null);
	useEffect(() => {
		let id = 0;
		const tick = () => {
			mesh.current.rotation.y += 0.01;
			id = requestAnimationFrame(tick);
		};
		id = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(id);
	}, []);
	return (
		<mesh ref={mesh}>
			<boxGeometry />
		</mesh>
	);
}
```

### 直した後

useFrame で毎フレームの処理を行う

```jsx
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";

export function Spinner() {
	const mesh = useRef(null);
	// XRセッション中も、通常の表示でも毎フレーム呼ばれる
	useFrame((state, delta) => {
		mesh.current.rotation.y += delta * 0.6;
	});
	return (
		<mesh ref={mesh}>
			<boxGeometry />
		</mesh>
	);
}
```

### ほかに指摘される書き方

次のフレームを await している

```jsx
import * as THREE from "three";

export async function reveal(mesh) {
	mesh.visible = false;
	await new Promise((resolve) => requestAnimationFrame(resolve));
	mesh.material = new THREE.MeshBasicMaterial({ color: "white" });
	mesh.visible = true;
}
```

素のThree.jsで、描画とは別に回している更新ループ

```js
import * as THREE from "three";

const clock = new THREE.Clock();
const mixers = [];

function updateAnimations() {
	const delta = clock.getDelta();
	for (const mixer of mixers) mixer.update(delta);
	window.requestAnimationFrame(updateAnimations);
}
updateAnimations();
```

### 指摘されない書き方

タイマーでも先へ進むようにしてある待ち

```jsx
import * as THREE from "three";

export async function reveal(mesh) {
	mesh.visible = false;
	await new Promise((resolve) => {
		requestAnimationFrame(resolve);
		setTimeout(resolve, 100);
	});
	mesh.material = new THREE.MeshBasicMaterial({ color: "white" });
	mesh.visible = true;
}
```

素のThree.jsで、setAnimationLoop の中から更新している

```js
import * as THREE from "three";

const clock = new THREE.Clock();
const mixers = [];

renderer.setAnimationLoop(() => {
	const delta = clock.getDelta();
	for (const mixer of mixers) mixer.update(delta);
	renderer.render(scene, camera);
});
```

XRセッション中かどうかを見て分けているループ

```js
import * as THREE from "three";

function previewLoop() {
	if (renderer.xr.isPresenting) return;
	updatePreview();
	requestAnimationFrame(previewLoop);
}
previewLoop();
```

1回だけの予約（ループではない）

```js
import * as THREE from "three";

window.addEventListener("resize", () => {
	requestAnimationFrame(() => {
		camera.aspect = window.innerWidth / window.innerHeight;
		camera.updateProjectionMatrix();
	});
});
```
