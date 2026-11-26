import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { parseArgs, runCli } from "../src/cli/run.js";

const example = fileURLToPath(new URL("../examples/broken-vr", import.meta.url));
const exampleR3F = fileURLToPath(new URL("../examples/broken-r3f", import.meta.url));
const exampleWorld = fileURLToPath(new URL("../examples/broken-world", import.meta.url));
const temporary: string[] = [];

function workdir(): string {
	const directory = mkdtempSync(path.join(tmpdir(), "webxr-audit-"));
	temporary.push(directory);
	return directory;
}

async function run(args: string[], cwd = process.cwd()) {
	let stdout = "";
	let stderr = "";
	const code = await runCli(args, {
		stdout: (text) => {
			stdout += text;
		},
		stderr: (text) => {
			stderr += text;
		},
		isTTY: false,
		env: {},
		cwd,
	});
	return { code, stdout, stderr };
}

afterAll(() => {
	for (const directory of temporary) rmSync(directory, { recursive: true, force: true });
});

describe("引数の解釈", () => {
	it("bangeo webxr audit と webxr-audit のどちらの呼び方も同じに扱う", () => {
		expect(parseArgs(["webxr", "audit", "src", "--fix"])).toMatchObject({
			command: "audit",
			target: "src",
			fix: true,
		});
		expect(parseArgs(["src", "--comfort", "--performance"])).toMatchObject({
			target: "src",
			only: ["comfort", "performance"],
		});
		expect(parseArgs(["--report"]).report).toBe("webxr-audit-report.html");
		expect(parseArgs(["--report", "out.md", "app"])).toMatchObject({
			report: "out.md",
			target: "app",
		});
		expect(parseArgs(["webxr", "features"]).command).toBe("features");
	});

	it("知らないオプションは終了コード2で断る", async () => {
		const result = await run(["--nope"]);
		expect(result.code).toBe(2);
		expect(result.stderr).toContain("Unknown option: --nope");
	});
});

describe("監査の実行", () => {
	it("問題があれば終了コード1で、チェックリストと件数を出す", async () => {
		const result = await run(["webxr", "audit", example, "--lang", "en"]);
		expect(result.code).toBe(1);
		expect(result.stdout).toContain("✕ WebXR session handling");
		expect(result.stdout).toContain("11 issues found (3 errors, 8 warnings)");
		expect(result.stdout).toContain("3 potentially auto-fixable");
		expect(result.stdout).toContain("Run: bangeo webxr audit --fix");
	});

	it("--json は機械で読める結果だけを標準出力に書く", async () => {
		const result = await run([example, "--json", "--lang", "ja"]);
		const json = JSON.parse(result.stdout);
		expect(json.summary).toMatchObject({ errors: 3, warnings: 8, fixable: 3 });
		expect(json.three.detected).toBe(true);
		const loop = json.checks.find(
			(check: { id: string }) => check.id === "session/raf-render-loop",
		);
		expect(loop.findings[0]).toMatchObject({ file: "main.js", line: 50, fixable: true });
		expect(
			json.features.find((feature: { id: string }) => feature.id === "hand-tracking").state,
		).toBe("unrequested");
	});

	it("カテゴリーを絞ると、その検査だけを行う", async () => {
		const result = await run([example, "--comfort", "--json"]);
		const categories = new Set(
			JSON.parse(result.stdout).checks.map((check: { category: string }) => check.category),
		);
		expect([...categories]).toEqual(["comfort"]);
	});

	it("Three.jsを使っていなければ、検査せずにその旨を伝える", async () => {
		const directory = workdir();
		writeFileSync(path.join(directory, "index.js"), "console.log('hello');\n");
		const result = await run([directory, "--lang", "en"]);
		expect(result.code).toBe(0);
		expect(result.stdout).toContain("No Three.js code was found");
	});
});

describe("XRセッション中のはまりどころ", () => {
	it("セッションを開始するコードがないワールドでも検査し、どこまで確かめた話かを添える", async () => {
		const result = await run(["webxr", "audit", exampleWorld, "--lang", "en"]);
		expect(result.code).toBe(1);
		expect(result.stdout).toContain("✕ Pitfalls inside an XR session");
		expect(result.stdout).toContain(
			"pitfall/image-decode-wait [confirmed on a device] [auto-fixable]",
		);
		expect(result.stdout).toContain("pitfall/page-animation-frame [documented]");
		expect(result.stdout).toContain("3 issues found (1 error, 2 warnings)");
		// 「WebXRが見つからないので対象外」とは言わない
		expect(result.stdout).not.toContain("No WebXR usage was found");
	});

	it("--json に、症状・原因・直す前と後のコード・確かめ方を含める", async () => {
		const json = JSON.parse((await run([exampleWorld, "--json", "--lang", "ja"])).stdout);
		expect(json.webxr.detected).toBe(false);
		expect(json.notes).toEqual([]);
		const decode = json.checks.find(
			(check: { id: string }) => check.id === "pitfall/image-decode-wait",
		);
		expect(decode.category).toBe("pitfall");
		expect(decode.findings[0]).toMatchObject({ file: "World.jsx", line: 14, fixable: true });
		expect(decode.pitfall.symptom).toContain("いつまでも表示されません");
		expect(decode.pitfall.evidence).toMatchObject({
			level: "device",
			label: "実機で確認",
			date: "2026-11-25",
		});
		expect(decode.pitfall.recipe.before).toContain("await texture.image.decode();");
		expect(decode.pitfall.recipe.after).toContain("new ImageBitmapLoader()");
		expect(decode.references.length).toBeGreaterThan(0);
	});

	it("--pitfall で、はまりどころだけを検査する", async () => {
		const json = JSON.parse((await run([example, "--pitfall", "--json"])).stdout);
		const categories = new Set(json.checks.map((check: { category: string }) => check.category));
		expect([...categories]).toEqual(["pitfall"]);
		expect(json.summary).toMatchObject({ errors: 0, warnings: 0 });
	});

	it("--fix は、decode() の待ちに上限を付ける", async () => {
		const directory = workdir();
		cpSync(exampleWorld, directory, { recursive: true });
		const result = await run([directory, "--fix", "--lang", "en"]);
		expect(result.stdout).toContain("Fixed: 1");
		expect(result.stdout).toContain("2 issues found (0 errors, 2 warnings)");
		expect(readFileSync(path.join(directory, "World.jsx"), "utf8")).toContain(
			"await Promise.race([texture.image.decode(), new Promise((resolve) => setTimeout(resolve, 500))]);",
		);
	});

	it("レポートにも、確かめ方を載せる", async () => {
		const directory = workdir();
		await run([exampleWorld, "--report", "report.html", "--lang", "ja"], directory);
		const html = readFileSync(path.join(directory, "report.html"), "utf8");
		expect(html).toContain("XRセッション中のはまりどころ");
		expect(html).toContain("確かめ方: 実機で確認（2026-11-25）。");
		await run([exampleWorld, "--report", "report.md", "--lang", "en"], directory);
		const markdown = readFileSync(path.join(directory, "report.md"), "utf8");
		expect(markdown).toContain("## Pitfalls inside an XR session");
	});

	it("pitfalls は、監査をせずに説明を出す", async () => {
		const all = await run(["webxr", "pitfalls", "--lang", "ja"]);
		expect(all.code).toBe(0);
		expect(all.stdout).toContain("# XRセッション中のはまりどころ");
		expect(all.stdout).toContain("## pitfall/image-decode-wait");
		expect(all.stdout).toContain("## pitfall/page-animation-frame");

		const one = await run(["webxr", "pitfalls", "page-animation-frame", "--lang", "en"]);
		expect(one.stdout).toContain("## pitfall/page-animation-frame");
		expect(one.stdout).not.toContain("## pitfall/image-decode-wait");

		const unknown = await run(["webxr", "pitfalls", "nope", "--lang", "en"]);
		expect(unknown.code).toBe(2);
		expect(unknown.stderr).toContain("No pitfall with that name: nope");

		const directory = workdir();
		const written = await run(["webxr", "pitfalls", "guide.md", "--lang", "ja"], directory);
		expect(written.code).toBe(0);
		expect(readFileSync(path.join(directory, "guide.md"), "utf8")).toBe(all.stdout);
	});
});

describe("React Three Fiberのプロジェクト", () => {
	it("R3F向けの名前のチェックリストと、構成のバージョンを出す", async () => {
		const result = await run(["webxr", "audit", exampleR3F, "--lang", "en"]);
		expect(result.code).toBe(1);
		expect(result.stdout).toContain("React Three Fiber ^9.5.0 · @react-three/xr ^6.6.29");
		expect(result.stdout).toContain("<XR> connects the XR session to the Canvas");
		expect(result.stdout).toContain("13 issues found (3 errors, 10 warnings), 2 notes");
		expect(result.stdout).not.toContain("not covered by the source checks");
	});

	it("--json にReact Three Fiberの情報を含める", async () => {
		const json = JSON.parse((await run([exampleR3F, "--json", "--lang", "ja"])).stdout);
		expect(json.three).toMatchObject({
			detected: true,
			reactThreeFiber: true,
			fiberVersion: "^9.5.0",
			reactXrVersion: "^6.6.29",
		});
		expect(json.summary).toMatchObject({ errors: 3, warnings: 10, infos: 2, fixable: 0 });
		const connected = json.checks.find(
			(check: { id: string }) => check.id === "session/xr-not-enabled",
		);
		expect(connected.title).toBe("<XR> でXRセッションをCanvasにつないでいる");
		expect(connected.findings[0]).toMatchObject({ file: "App.jsx", line: 55, severity: "error" });
	});

	it("HTMLレポートは、R3Fでの書き方で機能を説明する", async () => {
		const directory = workdir();
		await run([exampleR3F, "--report", "report.html", "--lang", "ja"], directory);
		const html = readFileSync(path.join(directory, "report.html"), "utf8");
		expect(html).toContain("React Three Fiber ^9.5.0");
		expect(html).toContain("&lt;button onClick={() =&gt; store.enterVR()}&gt;");
		expect(html).toContain("XRセッション中は &lt;EffectComposer&gt; を描画しないようにします");
	});
});

describe("--fix", () => {
	it("--dry-run では書き換えない", async () => {
		const directory = workdir();
		cpSync(example, directory, { recursive: true });
		const before = readFileSync(path.join(directory, "main.js"), "utf8");
		const result = await run([directory, "--fix", "--dry-run", "--lang", "en"]);
		expect(result.stdout).toContain("Planned fixes (not written): 3");
		expect(readFileSync(path.join(directory, "main.js"), "utf8")).toBe(before);
	});

	it("直せる問題を書き換え、再検査した結果を出す", async () => {
		const directory = workdir();
		cpSync(example, directory, { recursive: true });
		const result = await run([directory, "--fix", "--lang", "en"]);
		expect(result.stdout).toContain("Fixed: 3");
		expect(result.stdout).toContain("✓ WebXR session handling");
		const text = readFileSync(path.join(directory, "main.js"), "utf8");
		expect(text).toContain("renderer.setAnimationLoop(animate);");
		// 2回目は直すものがない
		const again = await run([directory, "--fix", "--lang", "en"]);
		expect(again.stdout).toContain("Nothing to fix automatically.");
		expect(readFileSync(path.join(directory, "main.js"), "utf8")).toBe(text);
	});
});

describe("レポート", () => {
	it("図解つきのHTMLを1ファイルで書き出す", async () => {
		const directory = workdir();
		await run([example, "--report", "report.html", "--lang", "ja"], directory);
		const html = readFileSync(path.join(directory, "report.html"), "utf8");
		expect(html).toContain("このままではヘッドセットで正しく動きません");
		expect(html).toContain('<svg class="fig fig-immersive-vr"');
		expect(html).toContain('<svg class="fig fig-hand-tracking"');
		expect(html).toContain("要求していない");
		// 外部のファイルを読み込まない
		expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)=/);
	});

	it("拡張子でMarkdownを選べる", async () => {
		const directory = workdir();
		await run([example, "--report", "report.md", "--lang", "en"], directory);
		const markdown = readFileSync(path.join(directory, "report.md"), "utf8");
		expect(markdown).toContain("## WebXR session handling");
		expect(markdown).toContain("**Hand tracking** `hand-tracking`（used but not requested）");
	});

	it("features は機能の図解だけを書き出す", async () => {
		const directory = workdir();
		const result = await run(["webxr", "features", "--lang", "en"], directory);
		expect(result.code).toBe(0);
		const html = readFileSync(path.join(directory, "webxr-features.html"), "utf8");
		expect(html).toContain("WebXR features, illustrated");
		expect((html.match(/<svg class="fig /g) ?? []).length).toBe(22);
	});
});

describe("設定ファイル", () => {
	it("除外パターン、ルールの無効化、重大度の上書きを反映する", async () => {
		const directory = workdir();
		cpSync(example, directory, { recursive: true });
		cpSync(path.join(example, "main.js"), path.join(directory, "third-party", "copy", "main.js"));
		const all = JSON.parse((await run([directory, "--json"])).stdout);
		expect(all.files.sources).toBe(3);

		writeFileSync(
			path.join(directory, "webxr-audit.config.json"),
			JSON.stringify({
				exclude: ["third-party/**"],
				rules: { "comfort/near-plane": "off", "visibility/antialias": "error" },
			}),
		);
		const json = JSON.parse((await run([directory, "--json"])).stdout);
		expect(json.files.sources).toBe(2);
		expect(json.checks.some((check: { id: string }) => check.id === "comfort/near-plane")).toBe(
			false,
		);
		const antialias = json.checks.find(
			(check: { id: string }) => check.id === "visibility/antialias",
		);
		expect(antialias.findings[0].severity).toBe("error");
	});
});
