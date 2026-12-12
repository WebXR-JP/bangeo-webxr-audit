# 実行中のシーンの検査

[← READMEに戻る](../README.md)

ソースコードからは分からない、実際のオブジェクトの数や位置は `auditScene()` で調べます。ブラウザーでもNode.jsでも動き、`three` をimportしないので、どのバージョンのシーンでも渡せます。

```js
import { auditScene, formatSceneReport } from "@bangeo/webxr-audit/scene";

const result = auditScene({ scene, camera, renderer });
console.log(formatSceneReport(result, "ja"));
```

調べる内容は、1フレームのドローコール数と三角形数（両眼と影の描画を含む見積もり）、ライトと影、テクスチャーの大きさ、UIまでの距離、文字の見かけの大きさ、頭に固定された表示です。

文字やUIは自動では見分けられない場合があります。troika-three-text、`TextGeometry`、`HTMLMesh` は認識します。それ以外は目印を付けてください。

```js
label.userData.xrAudit = { role: "text", fontSize: 0.05 }; // フォントサイズ（ローカル座標での高さ）
panel.userData.xrAudit = { role: "ui" };
```

XRセッション外で呼んだ場合は、原点（カメラに親があればその位置）に立ったときの目の高さ1.6mを視点として仮定します。

React Three Fiberでは、`useThree()` から受け取ったものをそのまま渡します。モデルの読み込みが終わってから呼んでください。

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
