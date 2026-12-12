# 図解つきレポート

[← READMEに戻る](../README.md)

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

サンプルは [sample-report.html](sample-report.html)（素のThree.jsの監査レポート）、[sample-report-r3f.html](sample-report-r3f.html)（React Three Fiberの監査レポート）、[sample-report-world.html](sample-report-world.html)（はまりどころを残したワールドの監査レポート）、[webxr-features.html](webxr-features.html)（機能の図解だけ）にあります。ブラウザーで開いてください。動きを減らす設定（`prefers-reduced-motion`）では、図は静止した状態で表示されます。

React Three Fiberのプロジェクトでは、機能の「コードでは」の欄が `store.enterVR()` や `createXRStore({ handTracking: false })` のような、R3Fでの書き方になります。
