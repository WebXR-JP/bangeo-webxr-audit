# Bangeo WebXR Audit

> Audit and fix WebXR experiences built with Three.js. Finds code that works on a normal page but breaks inside an XR session, and checks usability, comfort, performance, and compatibility, even without a VR headset. Built for developers and AI agents.

Three.jsで作ったWebXRコンテンツのソースコードを調べて、ヘッドセットで見たときに起きる問題を見つけ、直し方を示すオープンソースツールです。VR機器がなくても使えます。CLIやAIエージェントから利用できます。素のThree.jsと、React Three Fiber（`@react-three/fiber`・`@react-three/xr`）の両方に対応しています。

## できること

| できること                 | 何が変わるか                                                                                                   | 詳しく                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **はまりどころの検査**     | ふつうのページでは動くのに、XRセッションに入ると止まる・表示されない書き方を、実機で確かめる前に見つけられます | [検査項目](docs/checks.md#はまりどころ)・[一覧](skills/bangeo-webxr-audit/pitfalls.md) |
| **品質の検査**             | セッションの始め方、互換性、操作性、快適性、視認性、描画パフォーマンスの問題を、28項目で洗い出せます           | [検査項目](docs/checks.md#品質の検査)                                                  |
| **自動修正**（`--fix`）    | 機械的に安全に直せる問題は、コードを書き換えて直します。それ以外は直し方を表示します                           | [自動修正の範囲](docs/checks.md#自動修正の範囲)                                        |
| **React Three Fiber対応**  | 設定なしで自動判別し、同じ検査をR3Fの書き方（`<XR>`・`useFrame` など）に読み替えて調べます                     | [React Three Fiberへの対応](docs/react-three-fiber.md)                                 |
| **図解つきレポート**       | 使っているXR機能（ハンドトラッキング、参照空間など）と検査結果を、動く図つきの1枚のHTMLにまとめます            | [図解つきレポート](docs/report.md)                                                     |
| **実行中のシーンの検査**   | ドローコール数、三角形数、UIまでの距離、文字の見かけの大きさなど、ソースからは分からない数値を調べます         | [実行中のシーンの検査](docs/scene-audit.md)                                            |
| **AIエージェントから利用** | 検査 → 原因の確認 → 修正 → 再検査の手順をSkillとして渡せます。`--json` で結果を機械的に読めます                | [AIエージェントからの利用](#aiエージェントからの利用)                                  |

## 見つける問題

### はまりどころ（`pitfall/…`）

実機で起きた不具合をもとに、1件ずつ足しています。

| 検査                           | 重大度 | 症状                                                               | 確かめ方                       |
| ------------------------------ | ------ | ------------------------------------------------------------------ | ------------------------------ |
| `pitfall/image-decode-wait` *  | エラー | XRセッションに入ってから読み込んだ画像が、いつまでも表示されない   | 実機で確認（Pico、2026-11-25） |
| `pitfall/page-animation-frame` | 警告   | XRセッションに入ると、アニメーションや、フレームを待つ処理が止まる | 資料で確認（MDN、2026-11-26）  |

### 品質の検査

| カテゴリー     | 項目数 | 主に見つけるもの                                                                     |
| -------------- | ------ | ------------------------------------------------------------------------------------ |
| セッション処理 | 5      | `renderer.xr.enabled` の付け忘れ、`requestAnimationFrame` の描画ループ、入り口がない |
| 互換性         | 3      | `navigator.xr` の確認漏れ、廃止されたWebVR、`@react-three/xr` のバージョン違い       |
| 操作性         | 4      | マウス・キーボードだけの入力、見えないコントローラー、`hand-tracking` の要求漏れ     |
| 快適性         | 6      | カメラの強制回転、視界全体のポストエフェクト、`near` が大きい                        |
| 視認性         | 3      | アンチエイリアスの無効化、VR中に見えないDOMラベル、低すぎる描画解像度                |
| パフォーマンス | 7      | `EffectComposer`、ループ内の生成、大きなシャドウマップ、`transmission`               |

`*` は `--fix` で自動修正できる項目です。各ルールの名前・重大度・内容は [検査項目](docs/checks.md) にあります（互換性の `react-xr-version` はReact Three Fiberのプロジェクトだけで調べます）。

## すぐに試す

npmへの公開前です。現在はリポジトリを取得して使います。

```bash
pnpm install
pnpm build
node dist/cli.js webxr audit path/to/your-project
```

```text
✕ XRセッション中のはまりどころ
  ✕ 画像の decode() を、上限なしに待っていない pitfall/image-decode-wait [実機で確認] [自動修正できます]
      World.jsx:14:8
      画像の decode() が終わるのを待っています。Chromium 138までを土台にした単体VRのブラウザー（Picoで確認）では、…
      → 画像を fetch() と createImageBitmap() で読み込んでください（Three.jsなら ImageBitmapLoader）。…
```

| コマンド                                 | 内容                                                        |
| ---------------------------------------- | ----------------------------------------------------------- |
| `bangeo webxr audit [パス]`              | プロジェクトを検査します（読み取り専用）                    |
| `bangeo webxr audit --fix`               | 安全に自動修正できる問題を修正し、再検査します              |
| `bangeo webxr audit --report [ファイル]` | 図解つきレポートを書き出します（`.html` / `.md` / `.json`） |
| `bangeo webxr audit --json`              | 結果をJSONで出力します（エージェントやCI向け）              |
| `bangeo webxr pitfalls [名前]`           | はまりどころの説明を表示します                              |

すべてのオプション、出力例、終了コード、設定ファイル、1行だけ無効にする方法は [使い方](docs/usage.md) にあります。

## AIエージェントからの利用

[skills/bangeo-webxr-audit/SKILL.md](skills/bangeo-webxr-audit/SKILL.md) に、検査 → 原因の確認 → 修正 → 再検査の手順をまとめたSkillがあります。同じフォルダーの [pitfalls.md](skills/bangeo-webxr-audit/pitfalls.md) に、はまりどころの直し方（直す前と後のコード）が入っています。Claude Codeでは `.claude/skills/` に、Codexなどでは `.agents/skills/` にディレクトリーごとコピーして使います。

エージェントには `--json` の出力を読ませてください。各指摘に、場所・理由・直し方・自動修正の可否が入っています。はまりどころの検査には、症状・原因・直す前と後のコード・どこまで確かめた話かも入ります（`checks[].pitfall`）。

## ドキュメント

| ページ                                                      | 内容                                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| [使い方](docs/usage.md)                                     | インストール、コマンド一覧、出力例、設定                               |
| [検査項目](docs/checks.md)                                  | はまりどころと品質の検査の全ルール、対象外にする書き方、自動修正の範囲 |
| [はまりどころの一覧](skills/bangeo-webxr-audit/pitfalls.md) | 1件ずつの症状、原因、直す前と後のコード、根拠                          |
| [React Three Fiberへの対応](docs/react-three-fiber.md)      | ルールごとのR3Fでの読み替え                                            |
| [図解つきレポート](docs/report.md)                          | レポートの中身とサンプル                                               |
| [実行中のシーンの検査](docs/scene-audit.md)                 | `auditScene()` の使い方                                                |
| [検査できないことと、しきい値の根拠](docs/limitations.md)   | 制約と、数値の出典                                                     |
| [開発](docs/development.md)                                 | 開発の始め方、はまりどころの足し方                                     |

この検査は実機での確認を置き換えるものではありません。見やすさ、快適さ、フレームレートは、ヘッドセットで確かめてください。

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
