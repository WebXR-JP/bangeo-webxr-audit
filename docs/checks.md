# 検査項目

[← READMEに戻る](../README.md)

検査は「はまりどころ」と「品質の検査」の2種類です。

XRセッションを開始するコードが、プロジェクトの中になくても検査できます。セッションの開始をプラットフォームが受け持つワールドでは、はまりどころの検査が中心になります。

## はまりどころ

ふつうのページでは動くのに、XRセッションに入ると止まる、または表示されない書き方です。実機で起きた不具合を、同じ書き方をほかのプロジェクトでも見つけられるように、1件ずつ検査にしています。

たとえば、Picoで、VRに入ってから読み込む写真が1枚も表示されませんでした。VRに入る前に読み込んだ写真は表示され、ふつうのページでも表示されます。原因は、画像の `decode()` が終わるのを待ってから表示していたことでした。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれず、Chromium 138までは、そのあいだ `decode()` が終わりません。PCで開いて確かめても、この不具合には気づけません。

多くは同じ原因で起きます。単体VRのヘッドセットでは、XRセッション中はページ本体が描かれません。そのため、ページ本体の描画に合わせて進む処理は、セッションに入ると止まります。

| 検査                           | 重大度 | 症状                                                               | 確かめ方                       |
| ------------------------------ | ------ | ------------------------------------------------------------------ | ------------------------------ |
| `pitfall/image-decode-wait` *  | エラー | XRセッションに入ってから読み込んだ画像が、いつまでも表示されない   | 実機で確認（Pico、2026-11-25） |
| `pitfall/page-animation-frame` | 警告   | XRセッションに入ると、アニメーションや、フレームを待つ処理が止まる | 資料で確認（MDN、2026-11-26）  |

`*` は `--fix` で自動修正できる項目です。「確かめ方」は、どこまで確かめた話かを表します。「実機で確認」は、実機で起き、直したあとに直ったことまで実機で確かめたものです。「資料で確認」「ソースコードで確認」は、その端末で起きると確かめたものではありません。

症状、原因、直す前と後のコード、ヘッドセットなしで再現する方法は、[はまりどころの一覧](../skills/bangeo-webxr-audit/pitfalls.md) にあります。コマンドでも表示できます。

```bash
npx bangeo webxr pitfalls image-decode-wait
```

`examples/broken-world` は、XRセッションを開始するコードを持たないワールドのサンプルです。セッションの開始をプラットフォームが受け持つ構成を想定しています。

```text
Bangeo WebXR Audit 0.1.0
対象: examples/broken-world · Three.js 0.187.0 · React Three Fiber ^9.5.0 · ソース 1

✕ XRセッション中のはまりどころ
  ✕ 画像の decode() を、上限なしに待っていない pitfall/image-decode-wait [実機で確認] [自動修正できます]
      World.jsx:14:8
      画像の decode() が終わるのを待っています。Chromium 138までを土台にした単体VRのブラウザー（Picoで確認）では、…
      → 画像を fetch() と createImageBitmap() で読み込んでください（Three.jsなら ImageBitmapLoader）。…
  ⚠ window.requestAnimationFrame に頼らずに処理を進めている pitfall/page-animation-frame [資料で確認]
      World.jsx:22:8
      window.requestAnimationFrame が呼ばれるのを待っています。…
      World.jsx:65:9
      window.requestAnimationFrame で回しているループです。…
✓ 互換性
✓ 描画パフォーマンス

問題 3件（エラー 1件、警告 2件）
自動修正できる可能性があるもの 1件
```

誤って指摘しないために、次の書き方は対象から外します。

- 待ち時間に上限がある書き方。`Promise.race()` でタイマーと競争させている、`withTimeout()` のような名前の関数に渡している、などです。
- 結果を待っていない書き方。`image.decode()` を呼ぶだけで、終わるのを待たずに先へ進むコードです。
- XRセッション中かどうかを見て分けているコード。`renderer.xr.isPresenting` などで分岐している場所です。
- XRを扱うプロジェクトの描画ループ。`session/raf-render-loop` が調べます。
- 3Dの描画に関わらないファイルの `requestAnimationFrame` ループ。Three.jsもReact Three Fiberも使っていないファイルです。

## 品質の検査

`*` は `--fix` で自動修正できる場合がある項目です。「内容」は素のThree.jsでの書き方で説明しています。React Three Fiberでの読み替えは「[React Three Fiberへの対応](react-three-fiber.md)」の表を見てください。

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

## 自動修正の範囲

`--fix` が書き換えるのは、次の4種類だけです。それ以外の指摘には、直し方を表示します。

素のThree.jsのコードに対する修正（React Three Fiberの指摘には、まだ自動修正がありません）:

- レンダラーの生成直後に `renderer.xr.enabled = true` を追加する
- ループ関数の中の `requestAnimationFrame(関数)` を消し、起動している箇所を `renderer.setAnimationLoop(関数)` に置き換える。条件付きで予約している場合や `cancelAnimationFrame` を使っている場合は、挙動が変わるため修正しません
- セッション初期化オプションの `optionalFeatures` に `local-floor` または `hand-tracking` を追加する

どちらの書き方にも当たる修正:

- 画像の `decode()` の待ちを、0.5秒のタイマーとの `Promise.race()` に書き換える（`pitfall/image-decode-wait`）。終わらなくても先へ進むようにする、最小限の修正です。読み込み方は変えません。`createImageBitmap()` で読み込む書き方への変更は、[一覧](../skills/bangeo-webxr-audit/pitfalls.md) を見て行ってください
