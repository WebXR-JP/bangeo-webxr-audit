# モデルとテクスチャを軽くする

[← READMEに戻る](../README.md)

軽くしたいものは2つあり、方法が違います。

| 減らしたいもの               | 方法                           | 効くところ                         |
| ---------------------------- | ------------------------------ | ---------------------------------- |
| ファイル容量（読み込み時間） | テクスチャをWebPかAVIFにする   | ダウンロードが速くなる             |
| GPUメモリ（VRAM）            | テクスチャをKTX2にする         | メモリ不足や描画の重さが減る       |
| 両方                         | テクスチャを縮小する           | 1024 pxにすると、どちらも約1/4     |
| ファイル容量（ジオメトリ）   | MeshoptかDracoで圧縮する       | 頂点の多いモデルで効く             |

WebPとAVIFは、ファイルは小さくなりますが、GPUの上では非圧縮に展開されます。GPUメモリは減りません。KTX2（Basis Universal）は、GPUの上でも圧縮されたままです。Metaも、Quest向けのWebXRではKTX2を勧めています（[WebXRパフォーマンスのベストプラクティス](https://developers.meta.com/horizon/documentation/web/webxr-perf-bp/)）。

変換には [glTF Transform](https://gltf-transform.dev/) を使います。

## 実際に測った結果

Khronosのサンプルモデル [DamagedHelmet](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DamagedHelmet)（2048 pxのJPEGテクスチャ5枚、約4.6万頂点）を、glTF Transform 4.5.1とKTX-Software 4.4.2で変換しました。GPUメモリは、テクスチャ5枚の合計です。

| 変換                                         | ファイル容量 | GPUメモリ |
| -------------------------------------------- | ------------ | --------- |
| 元のまま（JPEG）                             | 3.60 MB      | 112 MB    |
| WebP                                         | 1.74 MB      | 112 MB    |
| AVIF                                         | 1.23 MB      | 112 MB    |
| WebP + 1024 pxに縮小                         | 0.88 MB      | 28 MB     |
| KTX2（すべてETC1S）                          | 2.20 MB      | 14 MB     |
| KTX2（色はETC1S、それ以外はUASTC）           | 9.18 MB      | 22 MB     |
| KTX2（すべてUASTC）                          | 12.88 MB     | 28 MB     |
| `optimize`（AVIF + Meshopt）                 | 0.87 MB      | 112 MB    |
| `optimize`（WebP + Meshopt）                 | 1.38 MB      | 112 MB    |
| `optimize`（KTX2 + Meshopt）                 | 7.59 MB      | 22 MB     |

分かること:

- **ファイル容量をとにかく減らすなら、AVIFかWebP**です。AVIFで約1/3、WebPで約1/2になりました。GPUメモリは変わりません。
- **GPUメモリを減らすなら、KTX2**です。ETC1Sで約1/8、UASTCで約1/4になりました。
- **UASTCは、ファイルが大きくなります**。すべてUASTCにすると、ファイルは元の約3.6倍でした。画質が要るテクスチャだけに使ってください。
- **すべてETC1Sにすると、ファイルもGPUメモリも減ります**。ただし、法線マップなどは画質が落ちやすいので、見た目を確認してください。
- ジオメトリの圧縮だけでは、Dracoで3.14 MB、Meshoptで3.24 MBでした。このモデルは容量のほとんどがテクスチャなので、効果は小さめです。

読み込みにかかる時間は測っていません。数値は、モデルと画像の内容で変わります。

## どれを選ぶか

- 回線が遅い、最初の表示を速くしたい: **AVIFかWebP**。テクスチャが多すぎなければ、これで十分です。
- テクスチャの合計が検査の目安（非圧縮で256 MB）を超える、VR中にメモリが足りない: **KTX2**。
- 迷ったら、まず**縮小**です。2048 pxを1024 pxにすると、ファイルもGPUメモリも約1/4になります。

AVIFは、WebPより小さくなりますが、古いブラウザでは読み込めません。対応を広く取りたい場合はWebPにしてください。

## まとめて軽くする

`optimize` は、不要なデータの削除、頂点の整理、ジオメトリの圧縮、テクスチャの変換を一度に行います。

```bash
npm install --global @gltf-transform/cli
```

ファイル容量を優先する場合:

```bash
gltf-transform optimize model.glb out.glb --texture-compress webp --compress meshopt
```

GPUメモリを優先する場合（[KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) のインストールが必要です）:

```bash
gltf-transform optimize model.glb out.glb --texture-compress ktx2 --compress meshopt
```

`--texture-compress` には `webp`、`avif`、`ktx2` を指定できます。`--texture-size 1024` を付けると、テクスチャを1024 px以下に縮小します。`optimize` は、既定でメッシュの簡略化も行います。形を変えたくない場合は `--simplify false` を付けてください。

1つずつ行う場合:

```bash
gltf-transform webp model.glb out.glb
```

```bash
gltf-transform avif model.glb out.glb
```

```bash
gltf-transform resize model.glb out.glb --width 1024 --height 1024
```

```bash
gltf-transform meshopt model.glb out.glb
```

```bash
gltf-transform draco model.glb out.glb
```

## KTX2でどれくらい変わるか

2048×2048 pxのテクスチャ1枚（ミップマップ付き）が使うGPUメモリです。

| 形式                             | GPUメモリ | 非圧縮との比 |
| -------------------------------- | --------- | ------------ |
| PNG、JPEG、WebP、AVIF（非圧縮に展開） | 約22 MB   | 1            |
| KTX2 UASTC                       | 約5.6 MB  | 1/4          |
| KTX2 ETC1S（透明あり）           | 約5.6 MB  | 1/4          |
| KTX2 ETC1S（透明なし）           | 約2.8 MB  | 1/8          |

- 非圧縮は1画素あたり32ビットです。Questでは、UASTCはASTC 4x4（8ビット）に、ETC1Sは ETC2（透明あり、8ビット）かETC1（透明なし、4ビット）に変換されます。変換先は、Three.js r187の `KTX2Loader` のソースコードで確認しました。
- 検査の目安は「非圧縮で合計256 MBまで」です。2048 pxの非圧縮なら約11枚で届きます。同じ256 MBに、KTX2なら約45〜91枚入ります。
- このツールは、圧縮したテクスチャを合計に数えません。

## KTX2の方式を選ぶ

| 方式  | 向いているテクスチャ                           | 特徴                               |
| ----- | ---------------------------------------------- | ---------------------------------- |
| ETC1S | 色のテクスチャ（ベースカラーなど）             | ファイルが小さい。画質はやや落ちる |
| UASTC | 法線マップ、粗さや金属度など、数値を持つマップ | 画質が高い。ファイルは大きめ       |

迷ったら、色はETC1S、法線マップはUASTCにしてください。

## KTX2に圧縮する

### glTFのモデルをまとめて圧縮する

glTF Transformと、[KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) を使います。

色のテクスチャをETC1Sにし、それ以外をUASTCにする例です。

```bash
gltf-transform etc1s model.glb model.glb --slots "baseColorTexture"
```

```bash
gltf-transform uastc model.glb model.glb --slots "{normalTexture,occlusionTexture,metallicRoughnessTexture}" --level 4 --zstd 18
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

KTX2を読み込むには、変換用のファイル（`basis_transcoder.js` と `basis_transcoder.wasm`）を、`node_modules/three/examples/jsm/libs/basis/` から公開フォルダーにコピーしてください。

### Three.js

```js
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const ktx2Loader = new KTX2Loader().setTranscoderPath("/basis/").detectSupport(renderer);

// 画像を1枚読み込む
const texture = await ktx2Loader.loadAsync("color.ktx2");

// KTX2やMeshoptを使ったglTFを読み込む
const gltf = await new GLTFLoader()
	.setKTX2Loader(ktx2Loader)
	.setMeshoptDecoder(MeshoptDecoder)
	.loadAsync("model.glb");
```

WebPとAVIFのテクスチャは、`GLTFLoader` がそのまま読み込みます。Dracoで圧縮したモデルには、`DRACOLoader` を `setDRACOLoader()` で渡してください。

### React Three Fiber

画像を1枚読み込むときは、`@react-three/drei` の `useKTX2` を使います。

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
