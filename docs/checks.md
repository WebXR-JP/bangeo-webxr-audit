# 検査項目

[← READMEに戻る](../README.md)

検査は、XRセッション固有の不具合の検出と、品質検査の2種類です。

XRセッションを開始するコードがプロジェクト内に存在しない場合も検査できます。セッションの開始をプラットフォーム側で行うワールドでは、主にXRセッション固有の不具合を検査します。

## XRセッション固有の不具合

通常のページでは動作するが、XRセッション中に停止する、または表示されない記述を検出します。実機で発生した不具合を、他のプロジェクトでも同じ記述を検出できるように、1件ずつ検査項目として追加しています。CLIの出力では「はまりどころ」と表示します。

例えば、Picoにおいて、VR開始後に読み込んだ写真が1枚も表示されない不具合が発生しました。VR開始前に読み込んだ写真は表示され、通常のページでも表示されます。原因は、画像の `decode()` の完了を待ってから表示していたことです。スタンドアロン型のVRヘッドセットでは、XRセッション中はページ本体が描画されません。Chromium 138以前を基にしたブラウザでは、その間 `decode()` が完了しません。この不具合は、PCで表示して確認しても検出できません。

この種の不具合の多くは、同じ原因で発生します。スタンドアロン型のVRヘッドセットでは、XRセッション中はページ本体が描画されません。そのため、ページ本体の描画に同期して進む処理は、XRセッション中に停止します。

| 検査項目                       | 重大度 | 症状                                                                     | 検証の程度                     |
| ------------------------------ | ------ | ------------------------------------------------------------------------ | ------------------------------ |
| `pitfall/image-decode-wait` *  | エラー | XRセッション開始後に読み込んだ画像が表示されない                         | 実機で確認（Pico、2026-11-25） |
| `pitfall/page-animation-frame` | 警告   | XRセッション開始後、アニメーションおよびフレームを待機する処理が停止する | 文献で確認（MDN、2026-11-26）  |

注記1 `*` は、`--fix` で自動修正できる項目を示します。

注記2 「検証の程度」は、どの範囲まで検証したかを示します。「実機で確認」は、実機で不具合が発生し、修正後に解消したことまで実機で確認したものを示します。「文献で確認」および「ソースコードで確認」は、その端末で不具合が発生することを実機では確認していないものを示します。

症状、原因、修正前と修正後のコード、およびヘッドセットを使用せずに再現する方法は、[XRセッション固有の不具合の一覧](../skills/bangeo-webxr-audit/pitfalls.md) に記載しています。次のコマンドでも表示できます。

```bash
npx bangeo webxr pitfalls image-decode-wait
```

`examples/broken-world` は、XRセッションを開始するコードを含まないワールドのサンプルです。セッションの開始をプラットフォーム側で行う構成を想定しています。このサンプルを検査したときの出力を次に示します。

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

誤検出を防ぐため、次の記述は検査の対象外とします。

- 待機時間に上限を設けている記述。例えば、`Promise.race()` でタイマと競合させている記述、`withTimeout()` のような名前の関数に渡している記述。
- 処理の完了を待機しない記述。例えば、`image.decode()` を呼び出すだけで、完了を待たずに次の処理に進む記述。
- XRセッション中かどうかによって処理を分岐している記述。例えば、`renderer.xr.isPresenting` などで分岐している箇所。
- XRを扱うプロジェクトの描画ループ。これは `session/raf-render-loop` で検査します。
- 3D描画に関与しないファイル（Three.jsもReact Three Fiberも使用していないファイル）にある `requestAnimationFrame` のループ。

## 品質検査

注記1 `*` は、`--fix` で自動修正できる場合がある項目を示します。

注記2 「内容」欄は、Three.js単体での記述を基に説明しています。React Three Fiberでの検査内容は、[React Three Fiberへの対応](react-three-fiber.md) を参照してください。

| 分類           | 検査項目                                  | 重大度      | 内容                                                                                                                              |
| -------------- | ----------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| セッション処理 | `session/xr-not-enabled` *                | エラー      | XRの開始手段があるが、`renderer.xr.enabled = true` の記述がない                                                                   |
|                | `session/raf-render-loop` *               | エラー      | 描画ループを `requestAnimationFrame` で実行している                                                                               |
|                | `session/reference-space-feature` *       | エラー      | `requestSession` を直接呼び出す際に、参照空間に必要な機能を要求していない                                                         |
|                | `session/request-without-user-activation` | エラー      | ユーザ操作を起点とせずに `requestSession` を呼び出している                                                                        |
|                | `session/no-entry-point`                  | 警告        | XRを有効にしているが、セッションを開始する手段がない                                                                              |
| 互換性         | `compatibility/navigator-xr-unguarded`    | 警告        | `navigator.xr` の存在を確認せずに使用している                                                                                     |
|                | `compatibility/webvr-legacy`              | エラー      | 廃止されたWebVRのAPIを使用している                                                                                                |
|                | `compatibility/react-xr-version`          | エラー      | `@react-three/xr` のバージョンと、コードの記述方法（v5またはv6）が一致していない（React Three Fiberを使用するプロジェクトだけが対象） |
| 操作性         | `input/desktop-only-input`                | 警告        | マウスおよびキーボードによる入力しかなく、VR中に操作できない                                                                      |
|                | `input/controller-not-visible`            | 警告        | コントローラに表示用のモデルを設定していない                                                                                      |
|                | `input/hand-tracking-feature` *           | 警告        | `getHand()` を使用しているが、`hand-tracking` を要求していない                                                                    |
|                | `input/navigator-gamepads`                | 警告        | XRコントローラの入力を `navigator.getGamepads()` で取得しようとしている                                                           |
| 快適性         | `comfort/forced-camera-rotation`          | エラー/警告 | カメラリグを傾けている、または継続的に回転させている                                                                              |
|                | `comfort/camera-transform-in-xr`          | 警告        | 描画ループ内でカメラを移動している（XR中は反映されない）                                                                          |
|                | `comfort/disorienting-post-effects`       | 警告        | ぼかし、残像、グリッチなど、視界全体を加工する効果を使用している                                                                  |
|                | `comfort/near-plane`                      | 警告        | `near` の値が大きく、手元の物体が欠けて表示される                                                                                 |
|                | `comfort/smooth-locomotion`               | 補足        | カメラリグを毎フレーム移動させている                                                                                              |
|                | `comfort/camera-start-pose`               | 補足        | `camera.position` で指定した位置が、XR中は使用されない                                                                            |
| 視認性         | `visibility/antialias`                    | 警告        | アンチエイリアスが無効になっている                                                                                                |
|                | `visibility/dom-labels-in-vr`             | 警告        | VR中に表示されない `CSS2DRenderer` などに依存している                                                                             |
|                | `visibility/framebuffer-scale`            | 警告        | 描画解像度を過度に下げている                                                                                                      |
| 描画性能       | `performance/postprocessing-in-xr`        | 警告        | `EffectComposer` によるポストエフェクトを使用している                                                                             |
|                | `performance/allocation-in-loop`          | 警告/補足   | 描画ループ内でジオメトリなどを毎フレーム生成している                                                                              |
|                | `performance/raycast-entire-scene`        | 警告        | 毎フレーム、シーン全体を対象にレイキャストを行っている                                                                            |
|                | `performance/shadow-map-size`             | 警告        | シャドウマップの大きさが4096 px以上である                                                                                          |
|                | `performance/transmission-material`       | 警告        | `transmission` を使用するマテリアルがある                                                                                         |
|                | `performance/framebuffer-scale`           | 警告        | 描画解像度を過度に上げている                                                                                                      |
|                | `performance/foveation-disabled`          | 補足        | 固定中心窩レンダリングを無効にしている                                                                                            |

## 自動修正の範囲

`--fix` で書き換えるのは、次の4種類だけです。それ以外の指摘については、修正方法を表示します。

Three.js単体のコードに対する修正（React Three Fiberの指摘に対する自動修正は、現在提供していません）:

- レンダラの生成直後に `renderer.xr.enabled = true` を追加する。
- ループ関数内の `requestAnimationFrame(関数)` を削除し、ループを開始している箇所を `renderer.setAnimationLoop(関数)` に置き換える。ただし、条件付きで呼び出している場合および `cancelAnimationFrame` を使用している場合は、動作が変わるため修正しない。
- セッション初期化オプションの `optionalFeatures` に、`local-floor` または `hand-tracking` を追加する。

どちらの記述方法にも適用する修正:

- 画像の `decode()` の待機を、0.5秒のタイマとの `Promise.race()` に書き換える（`pitfall/image-decode-wait`）。これは、`decode()` が完了しなくても次の処理に進むようにするための最小限の修正であり、画像の読込み方法は変更しない。`createImageBitmap()` を使用する読込み方法への変更は、[XRセッション固有の不具合の一覧](../skills/bangeo-webxr-audit/pitfalls.md) を参照して行うこと。
