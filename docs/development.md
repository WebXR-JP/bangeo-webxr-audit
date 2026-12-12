# 開発

[← READMEに戻る](../README.md)

```bash
pnpm install
```

```bash
pnpm run check
```

`check` は、Biomeによるチェック、型チェック、ビルド、テストを順に実行します。

## はまりどころを足す

実機で「ふつうのページでは動くのに、XRセッションに入ると動かない」不具合を直したら、同じ書き方を検査できるように足します。1件につき1ファイルです。

1. `src/source/pitfalls/` に `<名前>.ts` を作り、`definePitfall()` で書きます。[image-decode-wait.ts](../src/source/pitfalls/image-decode-wait.ts) が手本です。書くのは、次の内容です。
   - `symptom`（ユーザーにどう見えるか）、`cause`（なぜ起きるか）、`fix`（直し方）
   - `evidence`（どこまで確かめたか。起きた端末、確かめた日、ヘッドセットなしで再現する方法）と `references`（資料のURL）
   - `examples`（指摘される書き方と、指摘されない書き方。先頭の1組が、説明の「直す前」「直した後」になります）
   - 見つけ方。「何を使っているか」だけで決まるなら `uses`（グローバル関数の呼び出し、メソッドの呼び出し、モジュールの取り込み）に書きます。使い方まで見て判断するなら `find` を書きます
2. [src/source/pitfalls/index.ts](../src/source/pitfalls/index.ts) の一覧に並べます。
3. `pnpm run check` を実行します。`examples` に書いたコードを実際に検査して、指摘される・されないを確かめるテストが、自動でかかります。
4. `pnpm run docs` で、[はまりどころの一覧](../skills/bangeo-webxr-audit/pitfalls.md) を作り直します。[README](../README.md) の「見つける問題」の表と、[検査項目](checks.md#はまりどころ) の表にも1行足します。

`uses` だけで書く、いちばん小さな定義は次の形です（`someGlobalFunction` は、形を示すための仮の名前です）。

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

`evidence.level` は、確かめたとおりに書きます。`device` は、実機で起き、直したあとに直ったことまで実機で確かめたものだけに使います。ソースコードや資料から分かったことは `source` か `docs` にします。
