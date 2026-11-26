import { writeFile } from "node:fs/promises";
import path from "node:path";
import { type AuditOptions, type AuditReport, auditProject, TOOL } from "../audit.js";
import { DEVICE_BUDGETS, type DeviceProfile } from "../core/budgets.js";
import { detectLang, parseLang, pick } from "../core/i18n.js";
import { allFindings } from "../core/report.js";
import { CATEGORIES, type Category, type Finding, type Lang } from "../core/types.js";
import { applyFixes, planFixes } from "../fix/apply.js";
import { formatFeatureCatalogHtml, formatHtml } from "../reporters/html.js";
import { formatJson } from "../reporters/json.js";
import { formatMarkdown } from "../reporters/markdown.js";
import { findPitfall, formatPitfall, formatPitfallGuide } from "../reporters/pitfalls.js";
import { formatText } from "../reporters/text.js";
import { pitfalls } from "../source/pitfalls/index.js";

export interface CliIo {
	stdout: (text: string) => void;
	stderr: (text: string) => void;
	/** 色を付けてよい出力先か */
	isTTY: boolean;
	env: Record<string, string | undefined>;
	cwd: string;
}

interface CliOptions {
	command: "audit" | "features" | "pitfalls" | "help" | "version";
	target: string;
	fix: boolean;
	dryRun: boolean;
	json: boolean;
	report: string | null;
	only: Category[];
	lang?: Lang;
	device?: DeviceProfile;
	strict: boolean;
	verbose: boolean;
	color: boolean | null;
	config?: string;
}

const DEFAULT_REPORT = "webxr-audit-report.html";
const DEFAULT_CATALOG = "webxr-features.html";
const REPORT_EXTENSIONS = /\.(html?|md|json)$/i;

const HELP = {
	ja: `${TOOL.name} ${TOOL.version}
Three.jsで作ったWebXRコンテンツを診断し、直せる問題を修正します。

使い方:
  bangeo webxr audit [パス] [オプション]     プロジェクトを検査する
  bangeo webxr features [ファイル]           WebXR機能の図解だけを書き出す（既定は ${DEFAULT_CATALOG}）
  bangeo webxr pitfalls [名前|ファイル.md]   XRセッション中のはまりどころと直し方を表示する

オプション:
  --fix                 安全に自動修正できる問題を修正する
  --dry-run             --fix と併用し、書き込まずに修正内容だけを表示する
  --report [ファイル]   図解つきのレポートを書き出す（.html / .md / .json、既定は ${DEFAULT_REPORT}）
  --json                結果をJSONで標準出力に書く（エージェントやCI向け）
  --pitfall             XRセッション中のはまりどころだけを検査する
  --comfort             快適性だけを検査する（--performance --session --input --visibility --compatibility も同様）
  --only <一覧>         検査するカテゴリーをカンマ区切りで指定する
  --device <名前>       描画予算の基準にする端末（${Object.keys(DEVICE_BUDGETS).join(" / ")}）
  --strict              警告があっても終了コードを1にする
  --verbose, -v         合格したチェックと対象外のチェックも表示する
  --lang <ja|en>        出力の言語
  --config <ファイル>   設定ファイルを指定する（既定は webxr-audit.config.json）
  --no-color            色を付けない
  --version, -V         バージョンを表示する
  --help, -h            このヘルプを表示する

終了コード: 0 = エラーなし / 1 = エラーあり / 2 = 実行できなかった
`,
	en: `${TOOL.name} ${TOOL.version}
Audit WebXR content built with Three.js and fix what can be fixed safely.

Usage:
  bangeo webxr audit [path] [options]     Audit a project
  bangeo webxr features [file]            Write only the illustrated feature guide (default ${DEFAULT_CATALOG})
  bangeo webxr pitfalls [name|file.md]    Show the pitfalls inside an XR session and how to fix them

Options:
  --fix                 Fix the problems that can be fixed safely
  --dry-run             With --fix, show the changes without writing them
  --report [file]       Write an illustrated report (.html / .md / .json, default ${DEFAULT_REPORT})
  --json                Print the result as JSON to stdout (for agents and CI)
  --pitfall             Check only the pitfalls inside an XR session
  --comfort             Check comfort only (also --performance --session --input --visibility --compatibility)
  --only <list>         Comma-separated categories to check
  --device <name>       Device used for the rendering budget (${Object.keys(DEVICE_BUDGETS).join(" / ")})
  --strict              Exit with 1 on warnings as well
  --verbose, -v         Also list passed and skipped checks
  --lang <ja|en>        Output language
  --config <file>       Config file (default webxr-audit.config.json)
  --no-color            Disable colours
  --version, -V         Print the version
  --help, -h            Print this help

Exit codes: 0 = no errors / 1 = errors found / 2 = could not run
`,
};

class UsageError extends Error {}

export function parseArgs(argv: string[]): CliOptions {
	const options: CliOptions = {
		command: "audit",
		target: ".",
		fix: false,
		dryRun: false,
		json: false,
		report: null,
		only: [],
		strict: false,
		verbose: false,
		color: null,
	};
	const args = [...argv];
	// `bangeo webxr audit` と `webxr-audit` のどちらで呼ばれても同じに扱う
	if (args[0] === "webxr") args.shift();
	if (args[0] === "features") {
		args.shift();
		options.command = "features";
	} else if (args[0] === "pitfalls") {
		args.shift();
		options.command = "pitfalls";
	} else if (args[0] === "audit") {
		args.shift();
	}

	const positionals: string[] = [];
	const takeValue = (flag: string, inline: string | undefined): string => {
		if (inline !== undefined) return inline;
		const next = args.shift();
		if (next === undefined || next.startsWith("-")) throw new UsageError(`${flag} needs a value`);
		return next;
	};

	while (args.length > 0) {
		const raw = args.shift() as string;
		if (!raw.startsWith("-")) {
			positionals.push(raw);
			continue;
		}
		const equals = raw.indexOf("=");
		const flag = equals === -1 ? raw : raw.slice(0, equals);
		const inline = equals === -1 ? undefined : raw.slice(equals + 1);
		const category = flag.slice(2) as Category;
		if (flag.startsWith("--") && CATEGORIES.includes(category)) {
			options.only.push(category);
			continue;
		}
		switch (flag) {
			case "--fix":
				options.fix = true;
				break;
			case "--dry-run":
				options.dryRun = true;
				break;
			case "--json":
				options.json = true;
				break;
			case "--report": {
				if (inline !== undefined) options.report = inline || DEFAULT_REPORT;
				else if (args[0] !== undefined && REPORT_EXTENSIONS.test(args[0]))
					options.report = args.shift() as string;
				else options.report = DEFAULT_REPORT;
				break;
			}
			case "--only": {
				for (const name of takeValue(flag, inline).split(",")) {
					const trimmed = name.trim() as Category;
					if (!CATEGORIES.includes(trimmed)) throw new UsageError(`Unknown category: ${name}`);
					options.only.push(trimmed);
				}
				break;
			}
			case "--lang": {
				const lang = parseLang(takeValue(flag, inline));
				if (!lang) throw new UsageError("--lang must be ja or en");
				options.lang = lang;
				break;
			}
			case "--device": {
				const device = takeValue(flag, inline);
				if (!(device in DEVICE_BUDGETS)) throw new UsageError(`Unknown device: ${device}`);
				options.device = device as DeviceProfile;
				break;
			}
			case "--config":
				options.config = takeValue(flag, inline);
				break;
			case "--strict":
				options.strict = true;
				break;
			case "--verbose":
			case "-v":
				options.verbose = true;
				break;
			case "--no-color":
				options.color = false;
				break;
			case "--color":
				options.color = true;
				break;
			case "--help":
			case "-h":
				options.command = "help";
				break;
			case "--version":
			case "-V":
				options.command = "version";
				break;
			default:
				throw new UsageError(`Unknown option: ${raw}`);
		}
	}
	if (positionals.length > 1) throw new UsageError(`Unexpected argument: ${positionals[1]}`);
	if (positionals[0]) options.target = positionals[0];
	return options;
}

function describeFix(finding: Finding, lang: Lang): string {
	const where = finding.location ? `${finding.location.file}:${finding.location.line}` : "";
	return `  ${where}  ${finding.fix ? pick(finding.fix.description, lang) : ""}`;
}

export async function runCli(argv: string[], io: CliIo): Promise<number> {
	const lang = (() => {
		const index = argv.findIndex((arg) => arg === "--lang" || arg.startsWith("--lang="));
		const value =
			index === -1
				? undefined
				: argv[index]?.includes("=")
					? argv[index]?.split("=")[1]
					: argv[index + 1];
		return (
			parseLang(value) ??
			detectLang([io.env.BANGEO_LANG, io.env.LC_ALL, io.env.LC_MESSAGES, io.env.LANG])
		);
	})();

	let options: CliOptions;
	try {
		options = parseArgs(argv);
	} catch (error) {
		io.stderr(`${error instanceof Error ? error.message : String(error)}\n\n${HELP[lang]}`);
		return 2;
	}
	if (options.command === "help") {
		io.stdout(HELP[lang]);
		return 0;
	}
	if (options.command === "version") {
		io.stdout(`${TOOL.version}\n`);
		return 0;
	}
	if (options.command === "features") {
		// 監査をせず、WebXR機能の図解だけを書き出す
		const name = options.report ?? (options.target !== "." ? options.target : DEFAULT_CATALOG);
		const file = path.resolve(io.cwd, name);
		await writeFile(file, formatFeatureCatalogHtml(lang, TOOL), "utf8");
		io.stdout(
			lang === "ja"
				? `WebXR機能の図解を書き出しました: ${file}\n`
				: `Feature guide written to: ${file}\n`,
		);
		return 0;
	}

	if (options.command === "pitfalls") {
		// 監査をせず、はまりどころの説明を出す。名前を渡すとその1件、.md を渡すとファイルに書き出す
		const wanted = options.target === "." ? null : options.target;
		if (wanted !== null && /\.md$/i.test(wanted)) {
			const file = path.resolve(io.cwd, wanted);
			await writeFile(file, formatPitfallGuide(lang), "utf8");
			io.stdout(
				lang === "ja"
					? `はまりどころの説明を書き出しました: ${file}\n`
					: `Pitfall guide written to: ${file}\n`,
			);
			return 0;
		}
		if (wanted === null) {
			io.stdout(formatPitfallGuide(lang));
			return 0;
		}
		const pitfall = findPitfall(wanted);
		if (!pitfall) {
			const known = pitfalls.map((item) => item.name).join(", ");
			io.stderr(
				lang === "ja"
					? `その名前のはまりどころはありません: ${wanted}（あるもの: ${known}）\n`
					: `No pitfall with that name: ${wanted} (known: ${known})\n`,
			);
			return 2;
		}
		io.stdout(formatPitfall(pitfall, lang));
		return 0;
	}

	const auditOptions: AuditOptions = { target: path.resolve(io.cwd, options.target) };
	if (options.device) auditOptions.device = options.device;
	if (options.only.length > 0) auditOptions.only = options.only;
	if (options.config) auditOptions.configPath = path.resolve(io.cwd, options.config);

	let report: AuditReport;
	try {
		report = await auditProject(auditOptions);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT") {
			io.stderr(
				lang === "ja"
					? `パスが見つかりません: ${options.target}\n`
					: `Path not found: ${options.target}\n`,
			);
		} else {
			io.stderr(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
		}
		return 2;
	}
	report.target = options.target;

	const color = options.color ?? (io.isTTY && !io.env.NO_COLOR);
	const log = options.json ? io.stderr : io.stdout;

	if (options.fix) {
		const applied: Finding[] = [];
		for (let pass = 0; pass < 5; pass += 1) {
			const fixable = allFindings(report.checks).filter((finding) => finding.fix);
			if (fixable.length === 0) break;
			if (options.dryRun) {
				const planned = planFixes(fixable).fixes.filter((fix) => fix.applied);
				log(
					lang === "ja"
						? `修正する内容（書き込みません）: ${planned.length}件\n`
						: `Planned fixes (not written): ${planned.length}\n`,
				);
				for (const fix of planned) log(`${describeFix(fix.finding, lang)}\n`);
				log("\n");
				break;
			}
			const result = await applyFixes(report.root, fixable);
			applied.push(...result.fixes.filter((fix) => fix.applied).map((fix) => fix.finding));
			if (result.files.length === 0) break;
			report = await auditProject(auditOptions);
			report.target = options.target;
		}
		if (applied.length > 0) {
			log(lang === "ja" ? `修正しました: ${applied.length}件\n` : `Fixed: ${applied.length}\n`);
			for (const finding of applied) log(`${describeFix(finding, lang)}\n`);
			log("\n");
		} else if (!options.dryRun) {
			log(
				lang === "ja"
					? "自動修正できる問題はありませんでした。\n\n"
					: "Nothing to fix automatically.\n\n",
			);
		}
	}

	if (options.json) io.stdout(formatJson(report, lang));
	else io.stdout(formatText(report, { lang, color, verbose: options.verbose }));

	if (options.report !== null) {
		const file = path.resolve(io.cwd, options.report);
		const extension = path.extname(file).toLowerCase();
		const content =
			extension === ".json"
				? formatJson(report, lang)
				: extension === ".md"
					? formatMarkdown(report, lang)
					: formatHtml(report, lang);
		await writeFile(file, content, "utf8");
		log(lang === "ja" ? `\nレポートを書き出しました: ${file}\n` : `\nReport written to: ${file}\n`);
	}

	if (report.summary.errors > 0) return 1;
	if (options.strict && report.summary.warnings > 0) return 1;
	return 0;
}
