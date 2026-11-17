---

name: bangeo-webxr-audit
description: Three.jsで作ったWebXRコンテンツを検査して直すときに使う。「WebXRの問題を検査して」「VRで動かない」「VRで酔う」「ヘッドセットで重い」「ハンドトラッキングが出ない」「WebXRのレポートを出して」などで参照する。bangeo webxr audit を実行し、検査 → 原因の確認 → 修正 → 再検査を進める。Three.js以外（Babylon.js、A-Frame、PlayCanvas）は対象外。
---

# Bangeo WebXR Audit

Three.jsとWebXRの組み合わせ専用の検査ツール。ヘッドセットがなくても、ソースコードから問題を見つけて直せる。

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
- `features[]`: プロジェクトが使うXR機能。`state` が `unrequested` なら、使っているのにセッション開始時に要求していないので動かない。`caution` はXRでは避けたい処理
- `notes`: Three.jsやWebXRが見つからない、解析できないファイルがある、など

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

`--fix` が書き換えるのは、`renderer.xr.enabled = true` の追加、`requestAnimationFrame` のループから `renderer.setAnimationLoop` への置き換え、`optionalFeatures` への `local-floor` / `hand-tracking` の追加だけ。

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

### 4. 再検査する

直したら必ずもう一度検査し、指摘が消えたことと、新しい指摘が出ていないことを確かめる。

```bash
npx bangeo webxr audit
```

### 5. 報告する

- 直した項目と、残した項目（残した理由）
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

文字やUIを見分けられないときは `object.userData.xrAudit = { role: "text", fontSize: 0.05 }` や `{ role: "ui" }` を付ける。

## やらないこと

- 検査結果だけを根拠に「実機で問題ない」と言わない。
- `--fix` を、ユーザーがコードの変更を頼んでいないときに実行しない。検査だけの依頼なら `audit` までで止める。
- しきい値を、指摘を消す目的で緩めない。変える場合は、対象の端末と理由をユーザーに確認する。
