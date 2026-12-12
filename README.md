# Bangeo WebXR Audit

> Audit and fix WebXR experiences built with Three.js. Finds code that works on a normal page but breaks inside an XR session, and checks usability, comfort, performance, and compatibility, even without a VR headset. Built for developers and AI agents.

Bangeo WebXR Auditは、Three.jsで作成したWebXRコンテンツのソースコードを解析し、ヘッドセットで表示したときに発生する問題を検出して、修正方法を提示するオープンソースのツールです。VR機器がなくても使用できます。CLIのほか、AIエージェントからも利用できます。Three.js単体で記述したコードと、React Three Fiber（`@react-three/fiber` および `@react-three/xr`）で記述したコードの両方に対応しています。

## 機能一覧

| 機能                           | 効果                                                                                                                           | 詳細                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| XRセッション固有の不具合の検出 | 通常のページでは動作するが、XRセッション中に停止する、または表示されない記述を、実機で確認する前に検出できます                 | [検査項目](docs/checks.md#xrセッション固有の不具合)、[不具合の一覧](skills/bangeo-webxr-audit/pitfalls.md) |
| 品質検査                       | セッション処理、互換性、操作性、快適性、視認性および描画性能に関する問題を、28項目で検出できます                               | [検査項目](docs/checks.md#品質検査)                                                                        |
| 自動修正（`--fix`）            | 機械的かつ安全に修正できる問題は、ソースコードを書き換えて修正します。それ以外の問題には修正方法を表示します                   | [自動修正の範囲](docs/checks.md#自動修正の範囲)                                                            |
| React Three Fiberへの対応      | 設定なしで記述方法を自動判別し、同じ検査項目をReact Three Fiberの記述（`<XR>`、`useFrame` など）に対応させて検査します         | [React Three Fiberへの対応](docs/react-three-fiber.md)                                                     |
| 図解付きレポートの出力         | 使用しているXR機能（ハンドトラッキング、参照空間など）と検査結果を、アニメーション付きの図を含む単一のHTMLファイルに出力します | [図解付きレポート](docs/report.md)                                                                         |
| 実行中のシーンの検査           | ドローコール数、三角形数、UIまでの距離、文字の視角など、ソースコードからは判断できない値を計測します                           | [実行中のシーンの検査](docs/scene-audit.md)                                                                |
| AIエージェントからの利用       | 検査、原因の確認、修正、再検査の手順をスキルとして提供します。`--json` を指定すると、結果を機械可読な形式で出力します          | [AIエージェントからの利用](#aiエージェントからの利用)                                                      |

## 検出する問題

### XRセッション固有の不具合（`pitfall/…`）

実機で発生した不具合を基に、1件ずつ検査項目として追加しています。CLIの出力では「はまりどころ」と表示します。

| 検査項目                       | 重大度 | 症状                                                                     | 検証の程度                     |
| ------------------------------ | ------ | ------------------------------------------------------------------------ | ------------------------------ |
| `pitfall/image-decode-wait` *  | エラー | XRセッション開始後に読み込んだ画像が表示されない                         | 実機で確認（Pico、2026-11-25） |
| `pitfall/page-animation-frame` | 警告   | XRセッション開始後、アニメーションおよびフレームを待機する処理が停止する | 文献で確認（MDN、2026-11-26）  |

### 品質検査（28項目）

| 分類           | 検査項目                                  | 重大度      | 内容                                                                                                                                  |
| -------------- | ----------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| セッション処理 | `session/xr-not-enabled` *                | エラー      | XRの開始手段があるが、`renderer.xr.enabled = true` の記述がない                                                                       |
|                | `session/raf-render-loop` *               | エラー      | 描画ループを `requestAnimationFrame` で実行している                                                                                   |
|                | `session/reference-space-feature` *       | エラー      | `requestSession` を直接呼び出す際に、参照空間に必要な機能を要求していない                                                             |
|                | `session/request-without-user-activation` | エラー      | ユーザ操作を起点とせずに `requestSession` を呼び出している                                                                            |
|                | `session/no-entry-point`                  | 警告        | XRを有効にしているが、セッションを開始する手段がない                                                                                  |
| 互換性         | `compatibility/navigator-xr-unguarded`    | 警告        | `navigator.xr` の存在を確認せずに使用している                                                                                         |
|                | `compatibility/webvr-legacy`              | エラー      | 廃止されたWebVRのAPIを使用している                                                                                                    |
|                | `compatibility/react-xr-version`          | エラー      | `@react-three/xr` のバージョンと、コードの記述方法（v5またはv6）が一致していない（React Three Fiberを使用するプロジェクトだけが対象） |
| 操作性         | `input/desktop-only-input`                | 警告        | マウスおよびキーボードによる入力しかなく、VR中に操作できない                                                                          |
|                | `input/controller-not-visible`            | 警告        | コントローラに表示用のモデルを設定していない                                                                                          |
|                | `input/hand-tracking-feature` *           | 警告        | `getHand()` を使用しているが、`hand-tracking` を要求していない                                                                        |
|                | `input/navigator-gamepads`                | 警告        | XRコントローラの入力を `navigator.getGamepads()` で取得しようとしている                                                               |
| 快適性         | `comfort/forced-camera-rotation`          | エラー/警告 | カメラリグを傾けている、または継続的に回転させている                                                                                  |
|                | `comfort/camera-transform-in-xr`          | 警告        | 描画ループ内でカメラを移動している（XR中は反映されない）                                                                              |
|                | `comfort/disorienting-post-effects`       | 警告        | ぼかし、残像、グリッチなど、視界全体を加工する効果を使用している                                                                      |
|                | `comfort/near-plane`                      | 警告        | `near` の値が大きく、手元の物体が欠けて表示される                                                                                     |
|                | `comfort/smooth-locomotion`               | 補足        | カメラリグを毎フレーム移動させている                                                                                                  |
|                | `comfort/camera-start-pose`               | 補足        | `camera.position` で指定した位置が、XR中は使用されない                                                                                |
| 視認性         | `visibility/antialias`                    | 警告        | アンチエイリアスが無効になっている                                                                                                    |
|                | `visibility/dom-labels-in-vr`             | 警告        | VR中に表示されない `CSS2DRenderer` などに依存している                                                                                 |
|                | `visibility/framebuffer-scale`            | 警告        | 描画解像度を過度に下げている                                                                                                          |
| 描画性能       | `performance/postprocessing-in-xr`        | 警告        | `EffectComposer` によるポストエフェクトを使用している                                                                                 |
|                | `performance/allocation-in-loop`          | 警告/補足   | 描画ループ内でジオメトリなどを毎フレーム生成している                                                                                  |
|                | `performance/raycast-entire-scene`        | 警告        | 毎フレーム、シーン全体を対象にレイキャストを行っている                                                                                |
|                | `performance/shadow-map-size`             | 警告        | シャドウマップの大きさが4096 px以上である                                                                                             |
|                | `performance/transmission-material`       | 警告        | `transmission` を使用するマテリアルがある                                                                                             |
|                | `performance/framebuffer-scale`           | 警告        | 描画解像度を過度に上げている                                                                                                          |
|                | `performance/foveation-disabled`          | 補足        | 固定中心窩レンダリングを無効にしている                                                                                                |

注記1 `*` は、`--fix` で自動修正できる場合がある項目を示します。

注記2 「内容」欄は、Three.js単体での記述を基に説明しています。React Three Fiberでの検査内容は、[React Three Fiberへの対応](docs/react-three-fiber.md) を参照してください。検査の対象外とする記述および自動修正の範囲は、[検査項目](docs/checks.md) に記載しています。

## 使用方法

現在、npmには公開していません。リポジトリを取得して使用してください。

```bash
pnpm install
pnpm build
node dist/cli.js webxr audit path/to/your-project
```

出力例を次に示します。

```text
✕ XRセッション中のはまりどころ
  ✕ 画像の decode() を、上限なしに待っていない pitfall/image-decode-wait [実機で確認] [自動修正できます]
      World.jsx:14:8
      画像の decode() が終わるのを待っています。Chromium 138までを土台にした単体VRのブラウザー（Picoで確認）では、…
      → 画像を fetch() と createImageBitmap() で読み込んでください（Three.jsなら ImageBitmapLoader）。…
```

主なコマンドを次に示します。

| コマンド                                 | 説明                                                        |
| ---------------------------------------- | ----------------------------------------------------------- |
| `bangeo webxr audit [パス]`              | プロジェクトを検査する（ファイルは変更しない）              |
| `bangeo webxr audit --fix`               | 自動修正できる問題を修正し、再検査する                      |
| `bangeo webxr audit --report [ファイル]` | 図解付きレポートを出力する（`.html`、`.md` または `.json`） |
| `bangeo webxr audit --json`              | 検査結果をJSON形式で出力する（AIエージェントおよびCI向け）  |
| `bangeo webxr pitfalls [名前]`           | XRセッション固有の不具合の説明を表示する                    |

すべてのオプション、出力例、終了コード、設定ファイルおよび特定の行の検査を無効にする方法は、[使用方法](docs/usage.md) に記載しています。

## AIエージェントからの利用

[skills/bangeo-webxr-audit/SKILL.md](skills/bangeo-webxr-audit/SKILL.md) は、検査、原因の確認、修正、再検査の手順をまとめたスキルです。同じディレクトリの [pitfalls.md](skills/bangeo-webxr-audit/pitfalls.md) には、XRセッション固有の不具合の修正方法（修正前と修正後のコード）を記載しています。Claude Codeでは `.claude/skills/` に、Codexなどでは `.agents/skills/` に、ディレクトリごと複製して使用します。

AIエージェントには、`--json` を指定したときの出力を読み込ませてください。各指摘には、位置、理由、修正方法および自動修正の可否が含まれます。XRセッション固有の不具合の指摘には、さらに症状、原因、修正前と修正後のコード、検証の程度が含まれます（`checks[].pitfall`）。

## 文書一覧

| 文書                                                                    | 内容                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------ |
| [使用方法](docs/usage.md)                                               | インストール、コマンド、出力例、設定                         |
| [検査項目](docs/checks.md)                                              | 全検査項目、検査の対象外とする記述、自動修正の範囲           |
| [XRセッション固有の不具合の一覧](skills/bangeo-webxr-audit/pitfalls.md) | 不具合ごとの症状、原因、修正前と修正後のコード、根拠         |
| [React Three Fiberへの対応](docs/react-three-fiber.md)                  | 検査項目ごとのReact Three Fiberでの検査内容                  |
| [図解付きレポート](docs/report.md)                                      | レポートの構成とサンプル                                     |
| [実行中のシーンの検査](docs/scene-audit.md)                             | `auditScene()` の使用方法                                    |
| [制約およびしきい値の根拠](docs/limitations.md)                         | 検査できない事項、しきい値の出典                             |
| [開発](docs/development.md)                                             | 開発環境の準備、XRセッション固有の不具合の検査項目の追加手順 |

本ツールによる検査は、実機での確認に代わるものではありません。見やすさ、快適性およびフレームレートは、ヘッドセットで確認してください。

## English

Bangeo WebXR Audit checks WebXR content built with Three.js, written either as plain Three.js or with React Three Fiber (`@react-three/fiber` and `@react-three/xr`).

- `bangeo webxr audit [path]` runs two kinds of source checks. Pitfall checks (`pitfall/…`, 2 so far) find code that works on a normal page but stops or shows nothing inside an XR session; each one comes from a failure seen on a device or from documentation, and says which. Quality checks (27, or 28 for React Three Fiber projects, which add a version-mismatch check) cover session handling, compatibility, input, comfort, visibility and performance. The audit is read-only.
- Pitfalls are checked even when the project has no code that starts an XR session, as in worlds for platforms that start the session themselves. `bangeo webxr pitfalls [name]` prints the symptom, cause, before/after code and evidence of each pitfall; the same guide ships with the agent skill as [pitfalls.md](skills/bangeo-webxr-audit/pitfalls.md) (in Japanese; `--lang en` prints English).
- React Three Fiber projects are detected automatically. The same checks are read in R3F terms: for example, instead of `renderer.xr.enabled` (which R3F switches by itself) the audit looks for `<XR store={store}>` inside `<Canvas>`, and `useFrame` callbacks are treated as the render loop. Both `@react-three/xr` v5 and v6 are understood.
- `--fix` applies the fixes that are mechanical and safe. For plain Three.js code: enabling `renderer.xr.enabled`, replacing a `requestAnimationFrame` render loop with `renderer.setAnimationLoop`, and adding `local-floor` or `hand-tracking` to `optionalFeatures`. For any code: capping a wait on an image's `decode()` with a 0.5 s timer.
- `--report` writes a single self-contained HTML file. It explains each XR feature the project uses with an animated figure and shows whether the feature is actually requested when the session starts.
- `auditScene()` from `@bangeo/webxr-audit/scene` inspects a live Three.js scene: draw calls, triangles, lights, textures, UI distance and the angular size of text.

Output is in Japanese or English (`--lang ja|en`). The audit does not replace testing on a device. Detailed documentation is in Japanese under [docs/](docs/).

## ライセンス

MIT
