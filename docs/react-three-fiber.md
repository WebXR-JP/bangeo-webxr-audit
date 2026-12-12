# React Three Fiberへの対応

[← READMEに戻る](../README.md)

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
