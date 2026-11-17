# Bangeo WebXR Audit

> Audit and fix WebXR experiences built with Three.js. Automatically detect issues with usability, comfort, performance, and compatibility, even without a VR headset. Built for developers and AI agents.

Three.jsで制作されたWebXRコンテンツの品質を自動診断し、問題の検出と修正を支援するオープンソースツールです。VR機器がなくても、視認性・操作性・快適性・描画パフォーマンス・互換性を検査できます。CLIやAIエージェントから利用できます。

対象はThree.jsとWebXRの組み合わせに絞っています。素のThree.jsで書いたコードと、React Three Fiber（`@react-three/fiber` と `@react-three/xr`）で書いたコードの両方に対応しています。

## できること

- **検査**: ソースコードを解析し、Three.jsでWebXRを扱うときに起きやすい問題を27項目で調べます。React Three Fiberのプロジェクトでは、同じ項目をR3Fの書き方に読み替え、バージョンの食い違いを調べる1項目を加えた28項目で調べます。
- **自動修正**: 機械的に安全に直せる問題を `--fix` で書き換えます。`audit` だけなら読み取り専用です。
- **図解つきレポート**: プロジェクトが使っているXR機能（ハンドトラッキング、参照空間、ポストエフェクトなど）を、動く図と一緒に説明するHTMLを書き出します。
- **シーンの検査**: 実行中のThree.jsシーンを渡すと、ドローコール数、三角形数、文字の見かけの大きさ、UIまでの距離を調べます。

## 使い方

npmへの公開前です。現在はリポジトリを取得して使います。

```bash
pnpm install
```

```bash
pnpm build
```

```bash
node dist/cli.js webxr audit path/to/your-project
```

公開後は、プロジェクトに追加して次のように実行する想定です。

```bash
pnpm add -D @bangeo/webxr-audit
```

```bash
npx bangeo webxr audit
```

### コマンド

| コマンド                                 | 内容                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `bangeo webxr audit [パス]`              | プロジェクトを検査します（読み取り専用）                                                                |
| `bangeo webxr audit --fix`               | 安全に自動修正できる問題を修正し、再検査します                                                          |
| `bangeo webxr audit --fix --dry-run`     | 書き込まずに、修正する内容だけを表示します                                                              |
| `bangeo webxr audit --report [ファイル]` | 図解つきレポートを書き出します（`.html` / `.md` / `.json`）                                             |
| `bangeo webxr audit --json`              | 結果をJSONで標準出力に書きます（エージェントやCI向け）                                                  |
| `bangeo webxr audit --comfort`           | 快適性だけを検査します（`--performance` `--session` `--input` `--visibility` `--compatibility` も同様） |
| `bangeo webxr audit --device quest3`     | 描画予算の基準にする端末を変えます（既定は `quest2`）                                                   |
| `bangeo webxr features [ファイル]`       | 監査をせず、WebXR機能の図解だけを書き出します                                                           |

終了コードは、エラーなしが0、エラーありが1、実行できなかった場合が2です。`--strict` を付けると警告でも1になります。

### 出力例

`examples/broken-vr` は、デスクトップ向けのThree.jsのコードにVRButtonだけを足した、よくある状態を再現したサンプルです。

```text
Bangeo WebXR Audit 0.1.0
対象: examples/broken-vr · Three.js 0.187.0 · ソース 2

✕ WebXRセッション処理
  ✕ renderer.xr.enabled を有効にしている session/xr-not-enabled [自動修正できます]
      main.js:16:27
      XRセッションを開始するコードはありますが、renderer.xr.enabled = true が見つかりません。…
  ✕ 描画ループが renderer.setAnimationLoop で回っている session/raf-render-loop [自動修正できます]
✓ 互換性
⚠ 操作性（コントローラー・ハンド入力）
✕ 快適性
⚠ 視認性
⚠ 描画パフォーマンス

使っているXR機能: immersive-vr, local-floor, getController(), hand-tracking (未要求)

問題 11件（エラー 3件、警告 8件）
自動修正できる可能性があるもの 3件

実行: bangeo webxr audit --fix
```

## React Three Fiberへの対応

`@react-three/fiber` と `@react-three/xr` を使うプロジェクトも、同じコマンドで検査できます。どちらの書き方かは、取り込んでいるパッケージから自動で判断します。設定は要りません。

React Three Fiberでは、素のThree.jsで起きる「XRを開始できない」問題の一部が、そもそも起きません。R3Fがセッションの開始に合わせて `renderer.xr.enabled` と描画ループを自動で切り替えるためです。そのかわりにR3F特有の原因があるので、同じ検査項目をR3Fの書き方に読み替えて調べます。レポートに出る項目名と説明も、R3F向けの言葉に変わります。

| ルール                                                                  | 素のThree.jsで見るもの                | React Three Fiberで見るもの                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------- |
| `session/xr-not-enabled`                                                | `renderer.xr.enabled = true` があるか | `<Canvas>` の中に `<XR store={store}>` があるか。ないと `store.enterVR()` が失敗します       |
| `session/raf-render-loop`                                               | 描画ループが `setAnimationLoop` か    | `<Canvas frameloop="never">` になっていないか                                                |
| `session/request-without-user-activation`                               | `requestSession` を呼ぶ位置           | `store.enterVR()` を `useEffect` の中などで呼んでいないか                                    |
| `session/no-entry-point`                                                | VRButtonなどの入り口                  | `store.enterVR()` や `store.enterAR()` を呼ぶボタン                                          |
| `session/reference-space-feature`                                       | `requestSession` の機能指定           | `customSessionInit` に `local-floor` があるか                                                |
| `compatibility/react-xr-version`                                        | —                                     | インストールされている `@react-three/xr` と、コードの書き方（v5・v6）が合っているか          |
| `input/desktop-only-input`                                              | `getController()` などの有無          | メッシュの `onClick` などのポインターイベント（v6ではコントローラーと手からも届きます）      |
| `input/controller-not-visible`                                          | コントローラーのモデルやレイ          | `createXRStore({ controller: false })`、v5での `<Controllers />` の置き忘れ                  |
| `input/hand-tracking-feature`                                           | `optionalFeatures` の `hand-tracking` | `handTracking: false`、v5のボタンに渡した `sessionInit`                                      |
| `comfort/camera-transform-in-xr`                                        | 描画ループの中のカメラ操作            | `useFrame` の中のカメラ操作                                                                  |
| `comfort/forced-camera-rotation`・`comfort/smooth-locomotion`           | カメラリグの回転と移動                | `<XROrigin>` の回転と移動、`useXRControllerLocomotion` の設定                                |
| `comfort/camera-start-pose`                                             | `camera.position`                     | `<Canvas camera={{ position }}>`。XRでの開始位置は `<XROrigin>` で決めます                   |
| `comfort/near-plane`                                                    | カメラの `near`                       | `<Canvas camera={{ near }}>`。v6はXR用のカメラに差し替えて `near` を使わないため、対象外です |
| `comfort/disorienting-post-effects`・`performance/postprocessing-in-xr` | `EffectComposer` とパス               | `@react-three/postprocessing` の `<EffectComposer>` と効果                                   |
| `visibility/antialias`                                                  | `new WebGLRenderer({ antialias })`    | `<Canvas gl={{ antialias: false }}>`。R3Fの既定は有効です                                    |
| `visibility/dom-labels-in-vr`                                           | `CSS2DRenderer` など                  | `@react-three/drei` の `<Html>`                                                              |
| `visibility/framebuffer-scale`・`performance/framebuffer-scale`         | `setFramebufferScaleFactor()`         | `createXRStore({ frameBufferScaling })`                                                      |
| `performance/allocation-in-loop`・`performance/raycast-entire-scene`    | 描画ループの中の処理                  | `useFrame` の中の処理                                                                        |
| `performance/shadow-map-size`                                           | `shadow.mapSize`                      | `<directionalLight shadow-mapSize={[4096, 4096]}>` のような属性                              |
| `performance/foveation-disabled`                                        | `setFoveation(0)`                     | `createXRStore({ foveation: 0 })`、v5の `<XR>`（指定がないと無効になります）                 |
| `performance/transmission-material`                                     | `transmission`                        | `<meshPhysicalMaterial transmission>`、dreiの `<MeshTransmissionMaterial>`                   |

誤って指摘しないために、次の書き方は読み取って対象から外します。

- XRセッション中は表示しない書き方。`<IfInSessionMode>` で囲む、`useXR((state) => state.session)` や `gl.xr.isPresenting` で出し分ける、`isPresenting ? <VRPlayer /> : <DesktopPlayer />` のように親のコンポーネントが切り替える、などです。
- XRに関係しない別のレンダラー。XRを `<Canvas>` だけで扱っているプロジェクトでは、プレビュー用などに `new WebGLRenderer()` で作ったレンダラーとそのループは検査しません。

React Three Fiberの指摘には、まだ自動修正がありません。直し方を表示します。

`examples/broken-r3f` は、問題を残したR3Fのサンプルです。

```text
Bangeo WebXR Audit 0.1.0
対象: examples/broken-r3f · Three.js 0.187.0 · React Three Fiber ^9.5.0 · @react-three/xr ^6.6.29 · ソース 1

✕ WebXRセッション処理
  ✕ <XR> でXRセッションをCanvasにつないでいる session/xr-not-enabled
      App.jsx:55:3
      XRセッションを開始するコードはありますが、<Canvas> の中に <XR store={...}> が見つかりません。…
  ✕ 没入型セッションをユーザー操作から開始している session/request-without-user-activation
✓ 互換性
⚠ 操作性（コントローラー・ハンド入力）
✕ 快適性
⚠ 視認性
⚠ 描画パフォーマンス

使っているXR機能: immersive-vr, controller, <EffectComposer>, antialias: true, <Canvas shadows>

問題 13件（エラー 3件、警告 10件）、補足 2件
```

## 図解つきレポート

`--report` を付けると、外部ファイルを読み込まない1枚のHTMLを書き出します。

- **判定**: エラー・警告・補足・自動修正できる件数
- **このプロジェクトが使うXR機能**: コードから読み取った構成を、動く図と「ユーザーにはどう見えるか」の説明つきで並べます。使っているのにセッション開始時に要求していない機能は「要求していない」、XRでは避けたいポストエフェクトは「XRでは避ける」と表示します
- **検査結果**: カテゴリーごとの内訳と、指摘の場所・理由・直し方
- **そのほかのXR機能**: 使っていない機能の図解

図解は22項目あります。

| 分類                   | 項目                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| セッションの種類       | `immersive-vr`・`immersive-ar`・`inline`                                                         |
| 位置の基準（参照空間） | `local-floor`・`local`・`bounded-floor`・`unbounded`・`viewer`                                   |
| 操作の方法             | コントローラー・ハンドトラッキング                                                               |
| 現実空間の理解         | 平面の検出（ルームキャプチャー）・メッシュの検出・ヒットテスト・アンカー・深度の取得・照明の推定 |
| 表示                   | DOMオーバーレイ・レイヤー                                                                        |
| 描画の設定             | ポストエフェクト・アンチエイリアス・固定中心窩レンダリング・リアルタイムシャドウ                 |

サンプルは [docs/sample-report.html](docs/sample-report.html)（素のThree.jsの監査レポート）、[docs/sample-report-r3f.html](docs/sample-report-r3f.html)（React Three Fiberの監査レポート）、[docs/webxr-features.html](docs/webxr-features.html)（機能の図解だけ）にあります。ブラウザーで開いてください。動きを減らす設定（`prefers-reduced-motion`）では、図は静止した状態で表示されます。

React Three Fiberのプロジェクトでは、機能の「コードでは」の欄が `store.enterVR()` や `createXRStore({ handTracking: false })` のような、R3Fでの書き方になります。

## 検査項目

`*` は `--fix` で自動修正できる場合がある項目です。「内容」は素のThree.jsでの書き方で説明しています。React Three Fiberでの読み替えは「[React Three Fiberへの対応](#react-three-fiberへの対応)」の表を見てください。

| カテゴリー     | ルール                                    | 重大度      | 内容                                                                                                                      |
| -------------- | ----------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| セッション処理 | `session/xr-not-enabled` *                | エラー      | XRの入り口があるのに `renderer.xr.enabled = true` がない                                                                  |
|                | `session/raf-render-loop` *               | エラー      | 描画ループを `requestAnimationFrame` で回している                                                                         |
|                | `session/reference-space-feature` *       | エラー      | 自分で `requestSession` を呼ぶとき、参照空間に必要な機能を要求していない                                                  |
|                | `session/request-without-user-activation` | エラー      | ユーザー操作を経ずに `requestSession` を呼んでいる                                                                        |
|                | `session/no-entry-point`                  | 警告        | XRを有効にしているのに、セッションを開始する入り口がない                                                                  |
| 互換性         | `compatibility/navigator-xr-unguarded`    | 警告        | `navigator.xr` の有無を確かめずに使っている                                                                               |
|                | `compatibility/webvr-legacy`              | エラー      | 廃止されたWebVRのAPIを使っている                                                                                          |
|                | `compatibility/react-xr-version`          | エラー      | `@react-three/xr` のバージョンと、コードの書き方（v5・v6）が合っていない（React Three Fiberのプロジェクトだけで調べます） |
| 操作性         | `input/desktop-only-input`                | 警告        | マウス・キーボードの入力しかなく、VR中に操作できない                                                                      |
|                | `input/controller-not-visible`            | 警告        | コントローラーに見た目を付けていない                                                                                      |
|                | `input/hand-tracking-feature` *           | 警告        | `getHand()` を使うのに `hand-tracking` を要求していない                                                                   |
|                | `input/navigator-gamepads`                | 警告        | XRコントローラーの入力を `navigator.getGamepads()` で読もうとしている                                                     |
| 快適性         | `comfort/forced-camera-rotation`          | エラー/警告 | カメラリグを傾けている、または連続して回している                                                                          |
|                | `comfort/camera-transform-in-xr`          | 警告        | 描画ループでカメラを動かしている（XR中は反映されない）                                                                    |
|                | `comfort/disorienting-post-effects`       | 警告        | ぼけ・残像・グリッチなど、視界全体を加工する効果を使っている                                                              |
|                | `comfort/near-plane`                      | 警告        | `near` が大きく、手元が欠ける                                                                                             |
|                | `comfort/smooth-locomotion`               | 補足        | カメラリグを毎フレーム移動させている                                                                                      |
|                | `comfort/camera-start-pose`               | 補足        | `camera.position` で決めた位置がXRでは使われない                                                                          |
| 視認性         | `visibility/antialias`                    | 警告        | アンチエイリアスが無効                                                                                                    |
|                | `visibility/dom-labels-in-vr`             | 警告        | VR中に見えない `CSS2DRenderer` などに頼っている                                                                           |
|                | `visibility/framebuffer-scale`            | 警告        | 描画解像度を下げすぎている                                                                                                |
| パフォーマンス | `performance/postprocessing-in-xr`        | 警告        | `EffectComposer` によるポストエフェクトを使っている                                                                       |
|                | `performance/allocation-in-loop`          | 警告/補足   | 描画ループの中でジオメトリーなどを毎フレーム生成している                                                                  |
|                | `performance/raycast-entire-scene`        | 警告        | 毎フレーム、シーン全体にレイキャストしている                                                                              |
|                | `performance/shadow-map-size`             | 警告        | シャドウマップが4096px以上                                                                                                |
|                | `performance/transmission-material`       | 警告        | `transmission` を使うマテリアルがある                                                                                     |
|                | `performance/framebuffer-scale`           | 警告        | 描画解像度を上げすぎている                                                                                                |
|                | `performance/foveation-disabled`          | 補足        | 固定中心窩レンダリングを無効にしている                                                                                    |

### 自動修正の範囲

`--fix` が書き換えるのは、素のThree.jsのコードに対する次の3種類だけです。それ以外の指摘と、React Three Fiberの指摘には、直し方を表示します。

- レンダラーの生成直後に `renderer.xr.enabled = true` を追加する
- ループ関数の中の `requestAnimationFrame(関数)` を消し、起動している箇所を `renderer.setAnimationLoop(関数)` に置き換える。条件付きで予約している場合や `cancelAnimationFrame` を使っている場合は、挙動が変わるため修正しません
- セッション初期化オプションの `optionalFeatures` に `local-floor` または `hand-tracking` を追加する

## 実行中のシーンの検査

ソースコードからは分からない、実際のオブジェクトの数や位置は `auditScene()` で調べます。ブラウザーでもNode.jsでも動き、`three` をimportしないので、どのバージョンのシーンでも渡せます。

```js
import { auditScene, formatSceneReport } from "@bangeo/webxr-audit/scene";

const result = auditScene({ scene, camera, renderer });
console.log(formatSceneReport(result, "ja"));
```

調べる内容は、1フレームのドローコール数と三角形数（両眼と影の描画を含む見積もり）、ライトと影、テクスチャーの大きさ、UIまでの距離、文字の見かけの大きさ、頭に固定された表示です。

文字やUIは自動では見分けられない場合があります。troika-three-text、`TextGeometry`、`HTMLMesh` は認識します。それ以外は目印を付けてください。

```js
label.userData.xrAudit = { role: "text", fontSize: 0.05 }; // フォントサイズ（ローカル座標での高さ）
panel.userData.xrAudit = { role: "ui" };
```

XRセッション外で呼んだ場合は、原点（カメラに親があればその位置）に立ったときの目の高さ1.6mを視点として仮定します。

React Three Fiberでは、`useThree()` から受け取ったものをそのまま渡します。モデルの読み込みが終わってから呼んでください。

```jsx
import { auditScene, formatSceneReport } from "@bangeo/webxr-audit/scene";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

function SceneAudit() {
	const { scene, camera, gl } = useThree();
	useEffect(() => {
		console.log(formatSceneReport(auditScene({ scene, camera, renderer: gl }), "ja"));
	}, [scene, camera, gl]);
	return null;
}
```

## 設定

検査ルートに `webxr-audit.config.json` を置くか、`package.json` の `webxrAudit` に書きます。

```json
{
	"device": "quest3",
	"exclude": ["public/vendor/**"],
	"rules": {
		"comfort/smooth-locomotion": "off",
		"visibility/antialias": "error"
	},
	"budgets": {
		"uiMinDistance": 0.6,
		"drawCalls": { "warn": 150 }
	}
}
```

1行だけ無効にする場合は、直前の行にコメントを書きます。ルール名を省略すると、その行のすべての指摘を無効にします。

```js
// webxr-audit-disable-next-line comfort/forced-camera-rotation
rig.rotation.z = bank;
```

## AIエージェントからの利用

[skills/bangeo-webxr-audit/SKILL.md](skills/bangeo-webxr-audit/SKILL.md) に、検査 → 原因の確認 → 修正 → 再検査の手順をまとめたSkillがあります。Claude Codeでは `.claude/skills/` に、Codexなどでは `.agents/skills/` にディレクトリーごとコピーして使います。

エージェントには `--json` の出力を読ませてください。各指摘に、場所・理由・直し方・自動修正の可否が入っています。

## 検査できないことと制約

- この検査は実機での確認を置き換えるものではありません。見やすさ、快適さ、フレームレートは、ヘッドセットで確かめてください。
- ソースコードの検査は型情報を使わず、変数名とコードの形から判断します。レンダラーやカメラを独自のラッパーに包んでいる場合は、検出できないことがあります。
- React Three Fiberの検査は、`<XR>`・`createXRStore`・`useFrame` などの書き方から判断します。`<XR>` を別のパッケージのコンポーネントに包んでいて、それが検査するフォルダーに含まれない場合は、`<XR>` がないと誤って指摘することがあります。
- `@react-three/xr` のv5とv6は、コードの書き方とインストール済みのバージョンから見分けます。どちらとも決められない場合は、世代によって結果が変わる検査を行いません。
- ページを実際に開いてXRセッションに入る検査と、glTFアセットの検査は、まだありません。

## しきい値の根拠

数値はすべて設定で変更できます。次の資料を2026年11月17日に確認しました。

| 項目                            | 既定値                                                           | 根拠                                                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ドローコール（1フレーム、両眼） | Quest 2: 警告200・エラー600 / Quest 3: 警告300・エラー1000       | Meta「[テストとパフォーマンス分析](https://developers.meta.com/horizon/documentation/unity/unity-perf/)」のドローコールの目安。ネイティブアプリ向けの値です                |
| 三角形（1フレーム、両眼）       | Quest 2: 警告75万・エラー100万 / Quest 3: 警告130万・エラー180万 | 同上                                                                                                                                                                       |
| ライト・影・テクスチャー圧縮    | 環境光以外のライト2個まで、影を落とすライト1個まで               | Meta「[WebXRパフォーマンスのベストプラクティス](https://developers.meta.com/horizon/documentation/web/webxr-perf-bp/)」                                                    |
| UIまでの距離                    | 0.5m未満で警告                                                   | Meta「[Display](https://developers.meta.com/horizon/design/display/)」の「快適な表示距離」                                                                                 |
| 視点の回転と移動                | —                                                                | Meta「[快適性](https://developers.meta.com/horizon/design/comfort/)」                                                                                                      |
| 文字の見かけの大きさ            | 24dmm（約1.37°）未満で警告、0.8°未満でエラー                     | Google Daydreamのdmm（[解説](https://www.ryanhinojosa.com/2018/01/08/device-independent/)）。0.8°は、約20PPDの表示でフォントサイズが16px前後になる大きさとして置いた値です |
| ルームキャプチャーの説明        | —                                                                | Meta「[Browserでの複合現実サポート](https://developers.meta.com/horizon/documentation/web/webxr-mixed-reality/)」                                                          |

テクスチャーの大きさ（2048px超で警告、4096px超でエラー）と、シャドウマップ（4096px以上で警告）は、展開後のメモリー量から置いた目安で、特定の資料に基づく値ではありません。

Three.jsの挙動（VRButtonが既定で要求する機能、既定の参照空間、XR中のカメラの上書き）は、r187のソースコードで確認しています。

React Three Fiberと `@react-three/xr` の挙動は、次のバージョンのソースコードで2026年11月17日に確認しています。

| パッケージ                                               | 確認したバージョン | 確認した挙動                                                                                                                                                   |
| -------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@react-three/fiber`                                     | 8.18.0・9.5.0      | セッションの開始と終了に合わせて `xr.enabled` と描画ループを切り替える。`frameloop="never"` ではXRのフレームを描画しない。既定のレンダラーは `antialias: true` |
| `@react-three/xr`（`@pmndrs/xr`）                        | 6.6.29             | `<XR>` がないと `enterVR()` が失敗する。既定で要求する機能。コントローラーと手の既定の表示。セッション中はカメラを `gl.xr.getCamera()` に差し替える            |
| `@react-three/xr`                                        | 5.7.1              | `<XR>` の `foveation` の既定は0。`VRButton` の既定の機能リストと、`sessionInit` を渡したときの置き換え                                                         |
| `@react-three/postprocessing`（`postprocessing` 6.38.3） | 3.0.4              | XRセッション中かどうかを見る処理がない                                                                                                                         |
| `@react-three/drei`                                      | 10.7.7             | `<Html>` はDOM要素として描画する。`<MeshTransmissionMaterial>` は毎フレーム、シーン全体を別の描画先に描く                                                      |

## 開発

```bash
pnpm install
```

```bash
pnpm run check
```

`check` は、Biomeによるチェック、型チェック、ビルド、テストを順に実行します。

## English

Bangeo WebXR Audit checks WebXR content built with Three.js, written either as plain Three.js or with React Three Fiber (`@react-three/fiber` and `@react-three/xr`).

- `bangeo webxr audit [path]` runs 27 source checks across session handling, compatibility, input, comfort, visibility and performance (28 for React Three Fiber projects, which add a version-mismatch check). It is read-only.
- React Three Fiber projects are detected automatically. The same checks are read in R3F terms: for example, instead of `renderer.xr.enabled` (which R3F switches by itself) the audit looks for `<XR store={store}>` inside `<Canvas>`, and `useFrame` callbacks are treated as the render loop. Both `@react-three/xr` v5 and v6 are understood.
- `--fix` applies the fixes that are mechanical and safe, for plain Three.js code: enabling `renderer.xr.enabled`, replacing a `requestAnimationFrame` render loop with `renderer.setAnimationLoop`, and adding `local-floor` or `hand-tracking` to `optionalFeatures`.
- `--report` writes a single self-contained HTML file. It explains each XR feature the project uses with an animated figure and shows whether the feature is actually requested when the session starts.
- `auditScene()` from `@bangeo/webxr-audit/scene` inspects a live Three.js scene: draw calls, triangles, lights, textures, UI distance and the angular size of text.

Output is in Japanese or English (`--lang ja|en`). The audit does not replace testing on a device.

## ライセンス

MIT
