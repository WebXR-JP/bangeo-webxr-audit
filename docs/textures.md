# テクスチャの圧縮

[← READMEに戻る](../README.md)

テクスチャは、KTX2（Basis Universal）で圧縮してください。PNGやJPEGは、ファイルが小さくても、GPUの上では非圧縮に展開されます。KTX2は、GPUの上でも圧縮されたままです。Metaも、Quest向けのWebXRではKTX2を勧めています（[WebXRパフォーマンスのベストプラクティス](https://developers.meta.com/horizon/documentation/web/webxr-perf-bp/)）。

## どれくらい変わるか

2048×2048 pxのテクスチャ1枚（ミップマップ付き）が使うGPUメモリです。

| 形式                         | GPUメモリ | 非圧縮との比 |
| ---------------------------- | --------- | ------------ |
| PNG、JPEG（非圧縮に展開）    | 約22 MB   | 1            |
| KTX2 UASTC                   | 約5.6 MB  | 1/4          |
| KTX2 ETC1S（透明あり）       | 約5.6 MB  | 1/4          |
| KTX2 ETC1S（透明なし）       | 約2.8 MB  | 1/8          |

- 非圧縮は1画素あたり32ビットです。Questでは、UASTCはASTC 4x4（8ビット）に、ETC1Sは ETC2（透明あり、8ビット）かETC1（透明なし、4ビット）に変換されます。変換先は、Three.js r187の `KTX2Loader` のソースコードで確認しました。
- 検査の目安は「非圧縮で合計256 MBまで」です。2048 pxの非圧縮なら約11枚で届きます。同じ256 MBに、KTX2なら約45〜91枚入ります。
- このツールは、圧縮したテクスチャを合計に数えません。

## どちらの方式を使うか

| 方式  | 向いているテクスチャ                           | 特徴                               |
| ----- | ---------------------------------------------- | ---------------------------------- |
| ETC1S | 色のテクスチャ（ベースカラーなど）             | ファイルが小さい。画質はやや落ちる |
| UASTC | 法線マップ、粗さや金属度など、数値を持つマップ | 画質が高い。ファイルは大きめ       |

迷ったら、色はETC1S、法線マップはUASTCにしてください。

## 圧縮する

### glTFのモデルをまとめて圧縮する

[glTF Transform](https://gltf-transform.dev/) を使います。別に [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) のインストールが必要です。

```bash
npm install --global @gltf-transform/cli
```

色のテクスチャをETC1Sにし、それ以外をUASTCにする例です。

```bash
gltf-transform etc1s model.glb model.glb --slots "baseColorTexture"
```

```bash
gltf-transform uastc model.glb model.glb --slots "{normalTexture,occlusionTexture,metallicRoughnessTexture}" --level 4 --zstd 18
```

大きいテクスチャは、先に縮小できます。

```bash
gltf-transform resize model.glb model.glb --width 2048 --height 2048
```

### 画像を1枚ずつ圧縮する

KTX-Softwareの `ktx` コマンドを使います。

色のテクスチャ（ETC1S）:

```bash
ktx create --format R8G8B8A8_SRGB --encode basis-lz --generate-mipmap color.png color.ktx2
```

色のテクスチャ（UASTC）:

```bash
ktx create --format R8G8B8A8_SRGB --encode uastc --zstd 18 --generate-mipmap color.png color.ktx2
```

法線マップ（UASTC）。色ではないので、sRGBにしません。

```bash
ktx create --format R8G8B8A8_UNORM --assign-tf linear --encode uastc --zstd 18 --generate-mipmap normal.png normal.ktx2
```

`ktx create` の3つのコマンドは、KTX-Software 4.4.2で動くことを確認しました。

## 読み込む

変換用のファイル（`basis_transcoder.js` と `basis_transcoder.wasm`）を、`node_modules/three/examples/jsm/libs/basis/` から公開フォルダーにコピーしてください。

### Three.js

```js
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";

const ktx2Loader = new KTX2Loader().setTranscoderPath("/basis/").detectSupport(renderer);

// 画像を1枚読み込む
const texture = await ktx2Loader.loadAsync("color.ktx2");

// KTX2を使ったglTFを読み込む
const gltf = await new GLTFLoader().setKTX2Loader(ktx2Loader).loadAsync("model.glb");
```

### React Three Fiber

`@react-three/drei` の `useKTX2` と `useGLTF` を使います。

```jsx
import { useKTX2 } from "@react-three/drei";

function Panel() {
	const texture = useKTX2("color.ktx2", "/basis/");
	return (
		<mesh>
			<planeGeometry />
			<meshBasicMaterial map={texture} />
		</mesh>
	);
}
```

## 注意

- 圧縮すると画質は少し落ちます。文字や細い線のあるテクスチャは、圧縮後に見た目を確認してください。
- 縦横の画素数は、4の倍数にしてください。ミップマップを使う場合は、2のべき乗（1024、2048など）が安全です。
