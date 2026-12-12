# React Three Fiberへの対応

[← READMEに戻る](../README.md)

`@react-three/fiber` および `@react-three/xr` を使用するプロジェクトも、同じコマンドで検査できます。記述方法は、インポートしているパッケージから自動的に判別します。設定は不要です。

React Three Fiberでは、セッションの開始および終了に合わせて `renderer.xr.enabled` と描画ループが自動的に切り替わります。そのため、Three.js単体で発生する「XRセッションを開始できない」問題の一部は発生しません。一方で、React Three Fiber固有の原因があるため、同じ検査項目をReact Three Fiberの記述に対応させて検査します。レポートに出力する項目名および説明も、React Three Fiber向けの表現になります。

| 検査項目 | Three.js単体での検査内容 | React Three Fiberでの検査内容 | ID |
| --- | --- | --- | --- |
| XR描画が無効 | `renderer.xr.enabled = true` の有無 | `<Canvas>` 内の `<XR store={store}>` の有無。これがないと `store.enterVR()` が失敗する | `session/xr-not-enabled` |
| 描画ループの書き方 | 描画ループが `setAnimationLoop` であるか | `<Canvas frameloop="never">` を指定していないか | `session/raf-render-loop` |
| 操作なしでの開始 | `requestSession` の呼出し位置 | `store.enterVR()` を `useEffect` 内などで呼び出していないか | `session/request-without-user-activation` |
| 開始ボタンがない | VRButtonなどの開始手段 | `store.enterVR()` または `store.enterAR()` を呼び出すボタン | `session/no-entry-point` |
| 参照空間の要求漏れ | `requestSession` での機能の指定 | `customSessionInit` に `local-floor` が含まれているか | `session/reference-space-feature` |
| `@react-three/xr` のバージョン | — | インストールされている `@react-three/xr` と、コードの記述方法（v5またはv6）が一致しているか | `compatibility/react-xr-version` |
| VR中に使えない入力 | `getController()` などの有無 | メッシュの `onClick` などのポインタイベント（v6では、コントローラおよび手からもイベントが発生する） | `input/desktop-only-input` |
| コントローラが見えない | コントローラのモデルおよびレイ | `createXRStore({ controller: false })`、v5での `<Controllers />` の記述漏れ | `input/controller-not-visible` |
| ハンドトラッキングの要求漏れ | `optionalFeatures` の `hand-tracking` | `handTracking: false`、v5のボタンに渡した `sessionInit` | `input/hand-tracking-feature` |
| 効かないカメラ操作 | 描画ループ内でのカメラの操作 | `useFrame` 内でのカメラの操作 | `comfort/camera-transform-in-xr` |
| 視点の強制的な回転、連続的な移動 | カメラリグの回転および移動 | `<XROrigin>` の回転および移動、`useXRControllerLocomotion` の設定 | `comfort/forced-camera-rotation`<br>`comfort/smooth-locomotion` |
| 開始位置 | `camera.position` | `<Canvas camera={{ position }}>`。XRでの開始位置は `<XROrigin>` で指定する | `comfort/camera-start-pose` |
| ニアクリップが遠い | カメラの `near` | `<Canvas camera={{ near }}>`。v6はXR用のカメラに置き換えて `near` を使用しないため、検査の対象外とする | `comfort/near-plane` |
| 視界全体を加工する効果、ポストエフェクト | `EffectComposer` およびパス | `@react-three/postprocessing` の `<EffectComposer>` および効果 | `comfort/disorienting-post-effects`<br>`performance/postprocessing-in-xr` |
| アンチエイリアスが無効 | `new WebGLRenderer({ antialias })` | `<Canvas gl={{ antialias: false }}>`。React Three Fiberの既定値は有効 | `visibility/antialias` |
| VR中に見えないラベル | `CSS2DRenderer` など | `@react-three/drei` の `<Html>` | `visibility/dom-labels-in-vr` |
| 描画解像度（下げすぎ）、描画解像度（上げすぎ） | `setFramebufferScaleFactor()` | `createXRStore({ frameBufferScaling })` | `visibility/framebuffer-scale`<br>`performance/framebuffer-scale` |
| 描画ループ内でのオブジェクト生成、シーン全体へのレイキャスト | 描画ループ内の処理 | `useFrame` 内の処理 | `performance/allocation-in-loop`<br>`performance/raycast-entire-scene` |
| 大きなシャドウマップ | `shadow.mapSize` | `<directionalLight shadow-mapSize={[4096, 4096]}>` などの属性 | `performance/shadow-map-size` |
| 固定中心窩レンダリングが無効 | `setFoveation(0)` | `createXRStore({ foveation: 0 })`、v5の `<XR>`（指定しない場合は無効になる） | `performance/foveation-disabled` |
| 透過マテリアル | `transmission` | `<meshPhysicalMaterial transmission>`、`@react-three/drei` の `<MeshTransmissionMaterial>` | `performance/transmission-material` |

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
