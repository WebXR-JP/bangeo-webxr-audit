# 開発

[← READMEに戻る](../README.md)

## 開発環境の準備

次のコマンドを順に実行します。

```bash
pnpm install
```

```bash
pnpm run check
```

`check` は、Biomeによる静的検査、型検査、ビルドおよびテストを順に実行します。

## XRセッション固有の不具合の検査項目の追加

実機において、通常のページでは動作するがXRセッション中に動作しない不具合を修正した場合は、同じ記述を検出できるように検査項目を追加します。検査項目は、1件につき1ファイルで定義します。

1. `src/source/pitfalls/` に `<名前>.ts` を作成し、`definePitfall()` で定義します。[image-decode-wait.ts](../src/source/pitfalls/image-decode-wait.ts) を参考にしてください。定義する内容は、次のとおりです。
   - `symptom`（ユーザから見た症状）、`cause`（原因）、`fix`（修正方法）
   - `evidence`（検証の程度。発生した端末、確認日、ヘッドセットを使用せずに再現する方法）、`references`（文献のURL）
   - `examples`（指摘される記述と、指摘されない記述の例。先頭の1組が、説明文の「修正前」および「修正後」になります）
   - 検出方法。使用しているAPIだけで判断できる場合は、`uses`（グローバル関数の呼出し、メソッドの呼出し、モジュールのインポート）に記述します。使用方法まで解析して判断する場合は、`find` を記述します。
2. [src/source/pitfalls/index.ts](../src/source/pitfalls/index.ts) の一覧に追加します。
3. `pnpm run check` を実行します。`examples` に記述したコードを実際に検査し、指摘される記述と指摘されない記述を確認するテストが自動的に実行されます。
4. `pnpm run docs` を実行し、[XRセッション固有の不具合の一覧](../skills/bangeo-webxr-audit/pitfalls.md) を再生成します。また、[README](../README.md) の「検出する問題」の表と、[検査項目](checks.md#xrセッション固有の不具合) の表に、それぞれ1行を追加します（IDは検査項目の表に記載します）。

`uses` だけを使用する最小限の定義を、次に示します（`someGlobalFunction` は、構造を示すための仮の名前です）。

```ts
export const someFunction = definePitfall({
	name: "some-function",
	severity: "warning",
	title: l("…", "…"),
	symptom: l("…", "…"),
	cause: l("…", "…"),
	message: l("…", "…"),
	fix: l("…", "…"),
	evidence: { level: "device", date: "YYYY-MM-DD", where: l("…", "…") },
	examples: { bad: [{ label: l("…", "…"), code: "…" }], good: [{ label: l("…", "…"), code: "…" }] },
	uses: { call: ["someGlobalFunction"] },
});
```

`evidence.level` には、実際に検証した程度を正確に記述してください。`device` は、実機で不具合が発生し、修正後に解消したことまで実機で確認した場合にだけ使用します。ソースコードまたは文献から判明した事項には、`source` または `docs` を使用します。
