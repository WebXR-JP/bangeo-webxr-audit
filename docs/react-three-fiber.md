# React Three Fiberへの対応

[← READMEに戻る](../README.md)

`@react-three/fiber` および `@react-three/xr` を使用するプロジェクトも、同じコマンドで検査できます。記述方法は、インポートしているパッケージから自動的に判別します。設定は不要です。

React Three Fiberでは、セッションの開始および終了に合わせて `renderer.xr.enabled` と描画ループが自動的に切り替わります。そのため、Three.js単体で発生する「XRセッションを開始できない」問題の一部は発生しません。一方で、React Three Fiber固有の原因があるため、同じ検査項目をReact Three Fiberの記述に対応させて検査します。レポートに出力する項目名および説明も、React Three Fiber向けの表現になります。

| 検査項目                                                                 | Three.js単体での検査内容                  | React Three Fiberでの検査内容                                                                              |
| ------------------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `session/xr-not-enabled`                                                 | `renderer.xr.enabled = true` の有無       | `<Canvas>` 内の `<XR store={store}>` の有無。これがないと `store.enterVR()` が失敗する                     |
| `session/raf-render-loop`                                                | 描画ループが `setAnimationLoop` であるか  | `<Canvas frameloop="never">` を指定していないか                                                            |
| `session/request-without-user-activation`                                | `requestSession` の呼出し位置             | `store.enterVR()` を `useEffect` 内などで呼び出していないか                                                |
| `session/no-entry-point`                                                 | VRButtonなどの開始手段                    | `store.enterVR()` または `store.enterAR()` を呼び出すボタン                                                |
| `session/reference-space-feature`                                        | `requestSession` での機能の指定           | `customSessionInit` に `local-floor` が含まれているか                                                      |
| `compatibility/react-xr-version`                                         | —                                         | インストールされている `@react-three/xr` と、コードの記述方法（v5またはv6）が一致しているか                |
| `input/desktop-only-input`                                               | `getController()` などの有無              | メッシュの `onClick` などのポインタイベント（v6では、コントローラおよび手からもイベントが発生する）        |
| `input/controller-not-visible`                                           | コントローラのモデルおよびレイ            | `createXRStore({ controller: false })`、v5での `<Controllers />` の記述漏れ                                |
| `input/hand-tracking-feature`                                            | `optionalFeatures` の `hand-tracking`     | `handTracking: false`、v5のボタンに渡した `sessionInit`                                                    |
| `comfort/camera-transform-in-xr`                                         | 描画ループ内でのカメラの操作              | `useFrame` 内でのカメラの操作                                                                              |
| `comfort/forced-camera-rotation`、`comfort/smooth-locomotion`            | カメラリグの回転および移動                | `<XROrigin>` の回転および移動、`useXRControllerLocomotion` の設定                                          |
| `comfort/camera-start-pose`                                              | `camera.position`                         | `<Canvas camera={{ position }}>`。XRでの開始位置は `<XROrigin>` で指定する                                 |
| `comfort/near-plane`                                                     | カメラの `near`                           | `<Canvas camera={{ near }}>`。v6はXR用のカメラに置き換えて `near` を使用しないため、検査の対象外とする     |
| `comfort/disorienting-post-effects`、`performance/postprocessing-in-xr`  | `EffectComposer` およびパス               | `@react-three/postprocessing` の `<EffectComposer>` および効果                                             |
| `visibility/antialias`                                                   | `new WebGLRenderer({ antialias })`        | `<Canvas gl={{ antialias: false }}>`。React Three Fiberの既定値は有効                                      |
| `visibility/dom-labels-in-vr`                                            | `CSS2DRenderer` など                      | `@react-three/drei` の `<Html>`                                                                            |
| `visibility/framebuffer-scale`、`performance/framebuffer-scale`          | `setFramebufferScaleFactor()`             | `createXRStore({ frameBufferScaling })`                                                                    |
| `performance/allocation-in-loop`、`performance/raycast-entire-scene`     | 描画ループ内の処理                        | `useFrame` 内の処理                                                                                        |
| `performance/shadow-map-size`                                            | `shadow.mapSize`                          | `<directionalLight shadow-mapSize={[4096, 4096]}>` などの属性                                              |
| `performance/foveation-disabled`                                         | `setFoveation(0)`                         | `createXRStore({ foveation: 0 })`、v5の `<XR>`（指定しない場合は無効になる）                               |
| `performance/transmission-material`                                      | `transmission`                            | `<meshPhysicalMaterial transmission>`、`@react-three/drei` の `<MeshTransmissionMaterial>`                 |

誤検出を防ぐため、次の記述は解析したうえで検査の対象外とします。

- XRセッション中は表示しない記述。例えば、`<IfInSessionMode>` で囲む記述、`useXR((state) => state.session)` または `gl.xr.isPresenting` によって表示を切り替える記述、`isPresenting ? <VRPlayer /> : <DesktopPlayer />` のように親コンポーネントで切り替える記述。
- XRに関与しない別のレンダラ。XRを `<Canvas>` だけで扱っているプロジェクトでは、プレビュー用などに `new WebGLRenderer()` で生成したレンダラおよびそのループは検査しません。

React Three Fiberの指摘に対する自動修正は、現在提供していません。修正方法を表示します。

`examples/broken-r3f` は、問題を含むReact Three Fiberのサンプルです。このサンプルを検査したときの出力を次に示します。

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
