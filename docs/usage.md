# 使い方

[← READMEに戻る](../README.md)

## インストール

npmへの公開前です。現在はリポジトリを取得して使います。

```bash
pnpm install
```

```bash
pnpm build
```

```bash
node dist/cli.js webxr audit path/to/your-project
```

公開後は、プロジェクトに追加して次のように実行する想定です。

```bash
pnpm add -D @bangeo/webxr-audit
```

```bash
npx bangeo webxr audit
```

## コマンド

| コマンド                                 | 内容                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `bangeo webxr audit [パス]`              | プロジェクトを検査します（読み取り専用）                                                                |
| `bangeo webxr audit --fix`               | 安全に自動修正できる問題を修正し、再検査します                                                          |
| `bangeo webxr audit --fix --dry-run`     | 書き込まずに、修正する内容だけを表示します                                                              |
| `bangeo webxr audit --report [ファイル]` | 図解つきレポートを書き出します（`.html` / `.md` / `.json`）                                             |
| `bangeo webxr audit --json`              | 結果をJSONで標準出力に書きます（エージェントやCI向け）                                                  |
| `bangeo webxr audit --pitfall`           | はまりどころだけを検査します                                                                            |
| `bangeo webxr audit --comfort`           | 快適性だけを検査します（`--performance` `--session` `--input` `--visibility` `--compatibility` も同様） |
| `bangeo webxr audit --device quest3`     | 描画予算の基準にする端末を変えます（既定は `quest2`）                                                   |
| `bangeo webxr pitfalls [名前]`           | 監査をせず、はまりどころの説明を表示します。名前を渡すと、その1件だけを表示します                       |
| `bangeo webxr features [ファイル]`       | 監査をせず、WebXR機能の図解だけを書き出します                                                           |

終了コードは、エラーなしが0、エラーありが1、実行できなかった場合が2です。`--strict` を付けると警告でも1になります。

## 出力例

`examples/broken-vr` は、デスクトップ向けのThree.jsのコードにVRButtonだけを足した、よくある状態を再現したサンプルです。

```text
Bangeo WebXR Audit 0.1.0
対象: examples/broken-vr · Three.js 0.187.0 · ソース 2

✕ WebXRセッション処理
  ✕ renderer.xr.enabled を有効にしている session/xr-not-enabled [自動修正できます]
      main.js:16:27
      XRセッションを開始するコードはありますが、renderer.xr.enabled = true が見つかりません。…
  ✕ 描画ループが renderer.setAnimationLoop で回っている session/raf-render-loop [自動修正できます]
✓ 互換性
⚠ 操作性（コントローラー・ハンド入力）
✕ 快適性
⚠ 視認性
⚠ 描画パフォーマンス

使っているXR機能: immersive-vr, local-floor, getController(), hand-tracking (未要求)

問題 11件（エラー 3件、警告 8件）
自動修正できる可能性があるもの 3件

実行: bangeo webxr audit --fix
```

## 設定

検査ルートに `webxr-audit.config.json` を置くか、`package.json` の `webxrAudit` に書きます。

```json
{
	"device": "quest3",
	"exclude": ["public/vendor/**"],
	"rules": {
		"comfort/smooth-locomotion": "off",
		"visibility/antialias": "error"
	},
	"budgets": {
		"uiMinDistance": 0.6,
		"drawCalls": { "warn": 150 }
	}
}
```

1行だけ無効にする場合は、直前の行にコメントを書きます。ルール名を省略すると、その行のすべての指摘を無効にします。

```js
// webxr-audit-disable-next-line comfort/forced-camera-rotation
rig.rotation.z = bank;
```
