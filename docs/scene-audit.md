# 実行中のシーンの検査

[← READMEに戻る](../README.md)

ソースコードからは判断できない、実際のオブジェクトの数および位置は、`auditScene()` で検査します。`auditScene()` はブラウザおよびNode.jsのどちらでも動作します。`three` をインポートしないため、どのバージョンのThree.jsで作成したシーンでも渡すことができます。

```js
import { auditScene, formatSceneReport } from "@bangeo/webxr-audit/scene";

const result = auditScene({ scene, camera, renderer });
console.log(formatSceneReport(result, "ja"));
```

検査する内容は、次のとおりです。

- 1フレーム当たりのドローコール数および三角形数（両眼分および影の描画を含む推定値）
- ライトおよび影
- テクスチャの大きさ
- UIまでの距離
- 文字の視角
- 頭部に固定された表示

文字およびUIは、自動的に判別できない場合があります。troika-three-text、`TextGeometry` および `HTMLMesh` は自動的に判別します。それ以外のオブジェクトには、次のように識別用の情報を設定してください。

```js
label.userData.xrAudit = { role: "text", fontSize: 0.05 }; // フォントサイズ（ローカル座標での高さ）
panel.userData.xrAudit = { role: "ui" };
```

XRセッション外で呼び出した場合は、原点（カメラに親オブジェクトがある場合はその位置）に立ったときの目の高さ1.6 mを視点と仮定します。

React Three Fiberでは、`useThree()` から取得したオブジェクトをそのまま渡します。モデルの読込みが完了した後に呼び出してください。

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
