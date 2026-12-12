# 使用方法

[← READMEに戻る](../README.md)

## インストール

現在、npmには公開していません。リポジトリを取得し、次のコマンドを順に実行してください。

```bash
pnpm install
```

```bash
pnpm build
```

```bash
node dist/cli.js webxr audit path/to/your-project
```

npmへの公開後は、プロジェクトの開発依存パッケージとして追加し、次のように実行する予定です。

```bash
pnpm add -D @bangeo/webxr-audit
```

```bash
npx bangeo webxr audit
```

## コマンド

| コマンド                                 | 説明                                                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `bangeo webxr audit [パス]`              | プロジェクトを検査する（ファイルは変更しない）                                                                        |
| `bangeo webxr audit --fix`               | 自動修正できる問題を修正し、再検査する                                                                                |
| `bangeo webxr audit --fix --dry-run`     | ファイルを変更せず、修正内容だけを表示する                                                                            |
| `bangeo webxr audit --report [ファイル]` | 図解付きレポートを出力する（`.html`、`.md` または `.json`）                                                            |
| `bangeo webxr audit --json`              | 検査結果をJSON形式で標準出力に出力する（AIエージェントおよびCI向け）                                                  |
| `bangeo webxr audit --pitfall`           | XRセッション固有の不具合だけを検査する                                                                                |
| `bangeo webxr audit --comfort`           | 快適性だけを検査する（`--performance`、`--session`、`--input`、`--visibility` および `--compatibility` も同様）        |
| `bangeo webxr audit --device quest3`     | 描画負荷の基準とする端末を変更する（既定値は `quest2`）                                                               |
| `bangeo webxr pitfalls [名前]`           | 検査を行わず、XRセッション固有の不具合の説明を表示する。名前を指定した場合は、該当する1件だけを表示する               |
| `bangeo webxr features [ファイル]`       | 検査を行わず、WebXR機能の図解だけを出力する                                                                           |

終了コードは、エラーがない場合は0、エラーがある場合は1、実行できなかった場合は2です。`--strict` を指定すると、警告がある場合も1を返します。

## 出力例

`examples/broken-vr` は、デスクトップ向けのThree.jsのコードにVRButtonだけを追加した、よくある構成を再現したサンプルです。このサンプルを検査したときの出力を次に示します。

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

検査対象のルートディレクトリに `webxr-audit.config.json` を配置するか、`package.json` の `webxrAudit` に記述します。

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

特定の行の検査を無効にする場合は、その直前の行に次のコメントを記述します。検査項目名を省略すると、その行のすべての指摘を無効にします。

```js
// webxr-audit-disable-next-line comfort/forced-camera-rotation
rig.rotation.z = bank;
```
