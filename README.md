# Bangeo WebXR Audit

Three.jsで作成したWebXRコンテンツのソースコードを解析し、ヘッドセットで発生する問題を検出するツールです。VR機器は不要です。React Three Fiberにも対応しています。

## 機能

| 機能                                                   | 効果                                         |
| ------------------------------------------------------ | -------------------------------------------- |
| [品質検査](docs/checks.md)                             | 操作性、快適性、描画性能などの問題を検出する |
| [自動修正](docs/checks.md#自動修正の範囲)              | 安全に直せる問題はソースコードを修正する     |
| [React Three Fiberへの対応](docs/react-three-fiber.md) | 設定なしで自動判別して検査する               |
| [図解付きレポート](docs/report.md)                     | 使用しているXR機能と検査結果をHTMLで出力する |
| [実行中のシーンの検査](docs/scene-audit.md)            | ドローコール数、UIまでの距離などを計測する   |
| [AIエージェントからの利用](docs/agents.md)             | 検査から修正までをAIエージェントに任せられる |

## 検出する問題

### 品質検査

| 分類           | 検査項目                         | 目安                                      | 起きること                                                               | 出典                                                                                                                    |
| -------------- | -------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| セッション処理 | XR描画が無効 *                   |                                           | `renderer.xr.enabled = true` がなく、VRを開始できない                    |                                                                                                                         |
|                | 描画ループの書き方 *             |                                           | `requestAnimationFrame` で描画しており、VR中に画面が更新されない         |                                                                                                                         |
|                | 参照空間の要求漏れ *             |                                           | 参照空間に必要な機能を要求しておらず、VRを開始できない                   |                                                                                                                         |
|                | 操作なしでの開始                 |                                           | クリックなどの操作なしに `requestSession` を呼んでおり、開始が拒否される |                                                                                                                         |
|                | 開始ボタンがない                 |                                           | XRを有効にしているが、VRを開始する手段がない                             |                                                                                                                         |
|                | `requestAnimationFrame` のループ |                                           | VR中にアニメーションが止まる。VR中はページの描画が止まるため             | [MDN](https://developer.mozilla.org/en-US/docs/Web/API/XRSession/requestAnimationFrame)                                 |
| 互換性         | WebXR非対応の環境                |                                           | `navigator.xr` を確かめずに使っており、非対応の環境でエラーになる        |                                                                                                                         |
|                | 廃止されたWebVR                  |                                           | 廃止されたWebVRのAPIを使っている                                         |                                                                                                                         |
|                | `@react-three/xr` のバージョン   |                                           | インストールしたバージョンとコードの書き方（v5、v6）が合っていない       |                                                                                                                         |
|                | 画像の `decode()` 待ち *         |                                           | Picoで、VR中に読み込んだ画像が表示されない。`decode()` が終わらないため  | Picoの実機で確認                                                                                                        |
| 操作性         | VR中に使えない入力               |                                           | マウスとキーボードの操作しかなく、VR中に操作できない                     |                                                                                                                         |
|                | コントローラが見えない           |                                           | コントローラのモデルを表示していない                                     |                                                                                                                         |
|                | ハンドトラッキングの要求漏れ *   |                                           | `getHand()` を使っているが、`hand-tracking` を要求していない             |                                                                                                                         |
|                | コントローラ入力の読み方         |                                           | コントローラの入力を `navigator.getGamepads()` で読んでいる              |                                                                                                                         |
| 快適性         | 視点の強制回転                   |                                           | カメラを傾けたり回し続けたりしており、酔いやすい                         | Meta「[快適性](https://developers.meta.com/horizon/design/comfort/)」                                                   |
|                | 効かないカメラ操作               |                                           | 描画ループでカメラを動かしているが、VR中は反映されない                   |                                                                                                                         |
|                | 視界全体のエフェクト             |                                           | ぼかし、残像、グリッチなどで視界全体を加工しており、酔いやすい           | Meta「[快適性](https://developers.meta.com/horizon/design/comfort/)」                                                   |
|                | ニアクリップが遠い               |                                           | `near` が大きく、手元の物体が欠けて見える                                |                                                                                                                         |
|                | 連続移動                         |                                           | 視点を毎フレーム動かしており、酔いやすい                                 | Meta「[快適性](https://developers.meta.com/horizon/design/comfort/)」                                                   |
|                | 開始位置                         |                                           | `camera.position` で決めた位置が、VR中は使われない                       |                                                                                                                         |
| 視認性         | アンチエイリアスが無効           |                                           | 物体の輪郭がギザギザに見える                                             |                                                                                                                         |
|                | VR中に見えないラベル             |                                           | `CSS2DRenderer` などのHTMLの表示が、VR中は見えない                       |                                                                                                                         |
|                | 解像度の下げすぎ                 |                                           | 描画解像度が低く、表示がぼやける                                         |                                                                                                                         |
|                | UIまでの距離 †                   | 0.5 m以上                                 | 近すぎると目が疲れる                                                     | Meta「[Display](https://developers.meta.com/horizon/design/display/)」                                                  |
|                | 文字の大きさ †                   | 視角 約1.37°（24 dmm）以上                | 小さすぎると読みにくい                                                   | Google Daydreamのdmm（[解説](https://www.ryanhinojosa.com/2018/01/08/device-independent/)）                             |
| 描画性能       | ポリゴン数 †                     | 1フレーム両眼で75万まで（Quest 3は130万） | 多すぎると描画が重い                                                     | Meta「[テストとパフォーマンス分析](https://developers.meta.com/horizon/documentation/unity/unity-perf/)」               |
|                | ドローコール数 †                 | 1フレーム両眼で200まで（Quest 3は300）    | 多すぎると描画が重い                                                     | Meta「[テストとパフォーマンス分析](https://developers.meta.com/horizon/documentation/unity/unity-perf/)」               |
|                | ライトの数 †                     | 環境光以外2個、影を落とすもの1個まで      | 多すぎると描画が重い                                                     | Meta「[WebXRパフォーマンスのベストプラクティス](https://developers.meta.com/horizon/documentation/web/webxr-perf-bp/)」 |
|                | テクスチャの大きさ †             | 2048 pxまで                               | 大きすぎるとメモリを多く使う                                             |                                                                                                                         |
|                | シャドウマップの大きさ           | 4096 px未満                               | 大きすぎるとメモリを多く使う                                             |                                                                                                                         |
|                | ポストエフェクト                 |                                           | `EffectComposer` を使っており、描画が重い                                |                                                                                                                         |
|                | 毎フレームの生成                 |                                           | 描画ループの中で、ジオメトリなどを毎回作っている                         | Meta「[テストとパフォーマンス分析](https://developers.meta.com/horizon/documentation/unity/unity-perf/)」               |
|                | シーン全体へのレイキャスト       |                                           | 毎フレーム、シーン全体にレイキャストしている                             |                                                                                                                         |
|                | 透過マテリアル                   |                                           | 描画の重い `transmission` マテリアルを使っている                         |                                                                                                                         |
|                | 解像度の上げすぎ                 |                                           | 描画解像度が高すぎ、描画が重い                                           | Meta「[WebXRパフォーマンスのベストプラクティス](https://developers.meta.com/horizon/documentation/web/webxr-perf-bp/)」 |
|                | 固定中心窩レンダリングが無効     |                                           | 視野の端の描画を省く機能を切っており、描画が重い                         |                                                                                                                         |

`*` は自動修正できる項目です。`†` は [実行中のシーンの検査](docs/scene-audit.md) で調べる項目です。数値は設定で変えられます。ポリゴン数とドローコール数はネイティブアプリ向けの値です。根拠の詳細は [制約およびしきい値の根拠](docs/limitations.md) にあります。

## 使用方法

```bash
pnpm install
pnpm build
node dist/cli.js webxr audit path/to/your-project
```

詳細は [使用方法](docs/usage.md) を参照してください。

## コントリビュート

自由にコントリビュートしてください。Issueもプルリクエストも歓迎します。

実機のVRで動かなくなる書き方を見つけたら、ぜひ教えてください。検査として追加すれば、ほかの人も同じ不具合を避けられます。追加の手順は [開発](docs/development.md) にあります。

## ライセンス

MIT
