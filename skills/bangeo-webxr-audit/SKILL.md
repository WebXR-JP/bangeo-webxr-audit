---

name: bangeo-webxr-audit
description: Three.jsで作ったWebXRコンテンツを検査して直すときに使う。素のThree.jsと、React Three Fiber（@react-three/fiber、@react-three/xr）の両方が対象。セッションの開始をプラットフォームが受け持つワールドも検査できる。「WebXRの問題を検査して」「VRで動かない」「VRに入ると画像が出ない」「VRの中だけ止まる」「Picoで表示されない」「VRで酔う」「ヘッドセットで重い」「ハンドトラッキングが出ない」「WebXRのレポートを出して」などで参照する。bangeo webxr audit を実行し、検査 → 原因の確認 → 修正 → 再検査を進める。ふつうのページでは動くのにXRセッションの中では止まる書き方（はまりどころ）の直し方は、同じフォルダーの pitfalls.md にある。Three.js以外（Babylon.js、A-Frame、PlayCanvas）は対象外。
---

# Bangeo WebXR Audit

Three.jsとWebXRの組み合わせ専用の検査ツール。ヘッドセットがなくても、ソースコードから問題を見つけて直せる。素のThree.jsのコードと、React Three Fiberのコードのどちらも検査できる。どちらの書き方かは自動で判断される。

検査は2種類ある。

- **はまりどころ**（`pitfall/…`）: ふつうのページでは動くのに、XRセッションに入ると止まる、表示されない書き方。実機で起きた不具合をもとにしている。XRセッションを開始するコードがプロジェクトの中になくても検査する（プラットフォームの上で動くワールドなど）。直し方は [pitfalls.md](pitfalls.md) にある。
- **品質の検査**（`session/…` `comfort/…` など）: セッションの始め方、操作、快適さ、見やすさ、描画の重さ。

## 進め方

### 1. 検査する

JSONで受け取る。標準出力には結果だけが出る。

```bash
npx bangeo webxr audit --json --lang ja
```

パッケージが入っていなければ `pnpm add -D @bangeo/webxr-audit` で追加する。リポジトリを直接使う場合は `node <このリポジトリ>/dist/cli.js webxr audit <対象> --json`。

読むところ:

- `summary`: `errors` `warnings` `infos` `fixable`
- `checks[].findings[]`: `file` `line` `message`（何が起きるか）`hint`（直し方）`fixable`
- `checks[].pitfall`: はまりどころの検査にだけ付く。`symptom`（ユーザーにどう見えるか）`cause`（原因）`fix`（直し方）`recipe.before` と `recipe.after`（直す前と後のコード）`evidence`（どこまで確かめた話か。`level` が `device` なら実機で起きたこと）
- `features[]`: プロジェクトが使うXR機能。`state` が `unrequested` なら、使っているのにセッション開始時に要求していないので動かない。`caution` はXRでは避けたい処理
- `notes`: Three.jsが見つからない、解析できないファイルがある、など
- `three`: `reactThreeFiber` が true ならReact Three Fiberのプロジェクト。`fiberVersion` と `reactXrVersion` にバージョンが入る
- `webxr.detected`: XRセッションを開始するコードがプロジェクトの中にあるか。false でも検査は有効。セッションの開始を外側が受け持つ構成（プラットフォームの上で動くワールドなど）では false になり、始め方に関する検査だけが `skipped` になる

`three.detected` が false なら、このツールの対象ではない。その旨を伝えて終える。

### 2. 自動修正できるものを直す

まず内容を見せる。

```bash
npx bangeo webxr audit --fix --dry-run
```

ユーザーがコードの修正を頼んでいるなら、そのまま適用する。

```bash
npx bangeo webxr audit --fix
```

`--fix` が書き換えるのは、次の4種類だけ。

- `renderer.xr.enabled = true` の追加
- `requestAnimationFrame` の描画ループから `renderer.setAnimationLoop` への置き換え
- `optionalFeatures` への `local-floor` / `hand-tracking` の追加
- 画像の `decode()` の待ちに、0.5秒の上限を付ける（`pitfall/image-decode-wait`）

はじめの3つは素のThree.jsのコードが対象で、React Three Fiberの指摘は自動修正されない。4つめは、どちらの書き方にも当たる。

### 3. 残りを直す

`fixable` が false の指摘は、`hint` に沿って自分で直す。先に該当箇所を読み、指摘が実際に当てはまるかを確かめる。検査は型情報を使わず、変数名とコードの形で判断しているので、意図した実装を指摘していることがある。

- エラーから直す。セッションが開始できない、描画されない、強い不快感につながる問題。
- 快適性の指摘（視点の回転や移動）は、仕様として意図されている場合がある。勝手に消さず、スナップターンやテレポートを選べるようにする案を示して確認する。
- 意図どおりの実装なら、理由をコメントに書いたうえで無効化する。

```js
// 機体の傾きを表現するため、意図して傾けている
// webxr-audit-disable-next-line comfort/forced-camera-rotation
rig.rotation.z = bank;
```

JSXの中では、コメントを波かっこで囲んで書く。

```jsx
function Label() {
	return (
		<group>
			{/* 通常表示だけで使う説明用のラベル。XRでは別のUIを出している */}
			{/* webxr-audit-disable-next-line visibility/dom-labels-in-vr */}
			<Html center>ようこそ</Html>
		</group>
	);
}
```

### はまりどころ（`pitfall/…`）を直すとき

`pitfall/` で始まる指摘は、ふつうのページでは動くので、PCで開いて確かめても気づけない。指摘された場所を読み、次の順で直す。

1. [pitfalls.md](pitfalls.md) の、同じ名前の節を読む。症状、原因、直す前と後のコードがある。1件だけ読むなら `npx bangeo webxr pitfalls image-decode-wait` のように名前を渡す。
2. 「直した後」の書き方に合わせて書き直す。`--fix` が付ける上限は、止まらなくするための最小限の直し方。読み込み方から直せるなら、そちらを選ぶ。
3. もう一度検査して、指摘が消えたことを確かめる。
4. 「ヘッドセットなしで再現する」が書いてあれば、その方法で、直す前は止まり、直した後は動くことを確かめる。
5. 実機で確かめていないことは、そのまま伝える。`evidence.level` が `device` 以外の項目は、資料やソースコードから分かったことで、その端末で起きると確かめたものではない。

無効化のコメントで消すのは、XRセッションの中では呼ばれないと分かっている場所だけにする。理由をコメントに書く。

```js
// VRに入る前の読み込み画面でだけ呼ぶ
// webxr-audit-disable-next-line pitfall/image-decode-wait
await image.decode();
```

### 新しいはまりどころを見つけたとき

実機で「ふつうのページでは動くのに、XRセッションに入ると動かない」不具合を直したら、同じ書き方を検査できるように足しておく。足す場所は、このツールのリポジトリの `src/source/pitfalls/`。1件につき1ファイルで、症状、原因、直し方、確かめた端末と日付、指摘される書き方と指摘されない書き方の例を書く。手順はリポジトリの `docs/development.md` の「XRセッション固有の不具合の検査項目の追加」にある。ユーザーに、足すかどうかを確認してから進める。

### React Three Fiberのプロジェクトを直すとき

`three.reactThreeFiber` が true のときは、同じルールがR3Fの書き方に読み替えて検査されている。素のThree.jsの直し方（`renderer.xr.enabled = true` を足す、など）を当てはめない。

- **`session/xr-not-enabled`**: R3Fは `renderer.xr.enabled` と描画ループを自動で切り替えるので、足す必要はない。`<Canvas>` の直下に `<XR store={store}>` を置き、シーンの中身をその子にする。
- **`session/request-without-user-activation`**: `store.enterVR()` を `useEffect` から、ボタンの `onClick` に移す。
- **`compatibility/react-xr-version`**: コードとインストール済みの `@react-three/xr` の世代（v5・v6）が食い違っている。メジャーバージョンを上げるか、コードを書き直すかは影響が大きいので、ユーザーに確認してから進める。
- **`performance/postprocessing-in-xr`・`visibility/dom-labels-in-vr`**: 消さずに、XRセッション中だけ描画しないようにする。v6なら `<IfInSessionMode deny={["immersive-vr", "immersive-ar"]}>` で囲むか、`useXR((state) => state.session)` がないときだけ描画する。
- **`comfort/camera-transform-in-xr`**: 通常表示だけの演出なら、`useFrame` の先頭で `if (state.gl.xr.isPresenting) return` とする。XRでも視点を動かすなら `<XROrigin>` を動かす。
- **`comfort/camera-start-pose`**: XRでの開始位置は `<XROrigin position={[x, 0, z]} />` で決める。`<Canvas camera={{ position }}>` は通常表示用として残してよい。

### 4. 再検査する

直したら必ずもう一度検査し、指摘が消えたことと、新しい指摘が出ていないことを確かめる。

```bash
npx bangeo webxr audit
```

### 5. 報告する

- 直した項目と、残した項目（残した理由）
- はまりどころを直した場合は、ユーザーにどう見えていた不具合か（`symptom`）と、どう直したか
- 実機での確認が必要な点。この検査は、見やすさ、快適さ、フレームレートの実機確認を置き換えない

## 図解つきレポート

ユーザーがXRの用語（ハンドトラッキング、参照空間、local-floor、ルームキャプチャーなど）に慣れていないときや、関係者に共有するときは、HTMLのレポートを書き出す。

```bash
npx bangeo webxr audit --report webxr-audit-report.html
```

プロジェクトが使うXR機能を、動く図と「ユーザーにはどう見えるか」の説明つきで並べる。監査をせずに機能の図解だけが欲しいときは `npx bangeo webxr features`。

## 実行中のシーンを調べる

ドローコール数、三角形数、文字の見かけの大きさ、UIまでの距離は、ソースコードからは分からない。開発用のコードに一時的に入れるか、ブラウザーのコンソールで実行する。

```js
import { auditScene, formatSceneReport } from "@bangeo/webxr-audit/scene";
console.log(formatSceneReport(auditScene({ scene, camera, renderer }), "ja"));
```

React Three Fiberでは、`<Canvas>` の中のコンポーネントで `const { scene, camera, gl } = useThree()` を受け取り、`auditScene({ scene, camera, renderer: gl })` に渡す。

文字やUIを見分けられないときは `object.userData.xrAudit = { role: "text", fontSize: 0.05 }` や `{ role: "ui" }` を付ける。

## やらないこと

- 検査結果だけを根拠に「実機で問題ない」と言わない。
- はまりどころの指摘を、原因を直さずに無効化のコメントで消さない。PCでは動くので、消すと実機でしか分からなくなる。
- `--fix` を、ユーザーがコードの変更を頼んでいないときに実行しない。検査だけの依頼なら `audit` までで止める。
- しきい値を、指摘を消す目的で緩めない。変える場合は、対象の端末と理由をユーザーに確認する。
