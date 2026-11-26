/**
 * はまりどころ: ふつうのページでは動くのに、XRセッションの中では止まる・表示されない書き方。
 *
 * 実機で見つけた不具合を、1件につき1ファイルで足していく。足し方:
 *   1. このフォルダーに `<名前>.ts` を作り、definePitfall() で書く（image-decode-wait.ts が手本）
 *   2. index.ts の一覧に並べる
 *   3. `pnpm run check`（例のコードで検査を確かめるテストが、自動でかかる）
 *   4. `pnpm run docs`（スキルに入れる一覧 skills/bangeo-webxr-audit/pitfalls.md を作り直す）
 *
 * セッションを開始するコードがプロジェクトの中になくても検査する。セッションの開始を
 * プラットフォームが受け持つワールドでも、中で動くコードは同じ場所でつまずくため。
 */
import type {
	Fix,
	L10n,
	PitfallEvidence,
	PitfallInfo,
	RuleMeta,
	Severity,
} from "../../core/types.js";
import { calleePath, methodCall, type Node } from "../ast.js";
import type { FileModel } from "../file-model.js";
import type { ProjectModel } from "../project-model.js";
import { defineRule, type SourceRule, type SourceRuleContext } from "../rule.js";

export const PITFALL_PREFIX = "pitfall/";

export interface PitfallExample {
	/** 何の例か */
	label: L10n;
	code: string;
	/** ファイル名。既定は example.jsx（TypeScriptの例は .tsx にする） */
	path?: string;
}

export interface PitfallReport {
	file: FileModel;
	node: { start?: number | null; end?: number | null };
	/** その場所で何が起きるか。省略すると、定義の message を使う */
	message?: L10n;
	/** 直し方。省略すると、定義の fix を使う */
	hint?: L10n;
	severity?: Severity;
	/** 機械的に安全に直せるときだけ付ける */
	fix?: Fix | null;
}

export interface PitfallContext {
	project: ProjectModel;
	report(input: PitfallReport): void;
}

/**
 * 「何を使っているか」だけで決まる、いちばん単純な見つけ方。
 * 使い方まで見て判断する必要があるときは、find を書く。
 */
export interface PitfallUse {
	/** グローバル関数の呼び出し。`window.` `self.` `globalThis.` を付けた形も含む */
	call?: string[];
	/** メソッドの呼び出し（`何か.名前(...)`） */
	method?: string[];
	/** そのモジュールからの取り込み */
	import?: RegExp;
}

export interface PitfallDefinition {
	/** `pitfall/` に続く名前。英小文字とハイフン */
	name: string;
	severity: Severity;
	/** チェックリストに出す名前。合格している状態を言う（「〜していない」「〜している」） */
	title: L10n;
	/** ユーザーにはどう見えるか */
	symptom: L10n;
	/** なぜ起きるか */
	cause: L10n;
	/** 指摘した場所に出す文。そこで何をしていて、XRでは何が起きるか */
	message: L10n;
	/** 直し方 */
	fix: L10n;
	/** `--fix` が書き換える内容。find の中で fix を付けて報告する項目だけに書く */
	autofix?: L10n;
	evidence: PitfallEvidence;
	/** 根拠にした資料のURL */
	references?: string[];
	/**
	 * 指摘される書き方（bad）と、指摘されない書き方（good）。
	 * 先頭の1組は「直す前」「直した後」として説明書きに載る。テストは、すべての例を検査して確かめる。
	 */
	examples: { bad: PitfallExample[]; good: PitfallExample[] };
	/** 単純な見つけ方。find と両方を書いてもよい */
	uses?: PitfallUse;
	/** 使い方まで見る見つけ方 */
	find?(context: PitfallContext): void;
}

export interface Pitfall extends PitfallDefinition {
	id: string;
	info: PitfallInfo;
	rule: SourceRule;
}

const GLOBAL_PREFIXES = ["", "window.", "self.", "globalThis."];

/** `window.` などを付けた形も含めた、グローバル関数の呼び出し。同じ名前を自分で用意している場合は除く。 */
export function globalCalls(file: FileModel, ...names: string[]) {
	const wanted = new Set<string>();
	for (const name of names) for (const prefix of GLOBAL_PREFIXES) wanted.add(prefix + name);
	return file.calls.filter((call) => {
		const path = calleePath(call);
		if (path === null || !wanted.has(path)) return false;
		// `window.` などを付けて呼んでいれば、ブラウザーの関数に決まる
		if (path.includes(".")) return true;
		return !file.imports.has(path) && file.functionsNamed(path).length === 0;
	});
}

function findUses(use: PitfallUse, context: PitfallContext): void {
	for (const file of context.project.files) {
		const sites: Node[] = [];
		if (use.call) sites.push(...globalCalls(file, ...use.call));
		if (use.method) {
			const wanted = new Set(use.method);
			for (const call of file.calls) {
				const method = methodCall(call);
				if (method && wanted.has(method.name)) sites.push(call);
			}
		}
		if (use.import) {
			const seen = new Set<string>();
			for (const binding of file.imports.values()) {
				if (!use.import.test(binding.source) || seen.has(binding.source)) continue;
				seen.add(binding.source);
				sites.push(binding.node);
			}
		}
		for (const node of sites) context.report({ file, node });
	}
}

/** はまりどころを1件、定義する。 */
export function definePitfall(definition: PitfallDefinition): Pitfall {
	if (!/^[a-z][a-z0-9-]*$/.test(definition.name)) {
		throw new Error(`pitfall name must be lower-case words joined by hyphens: ${definition.name}`);
	}
	if (!definition.find && !definition.uses) {
		throw new Error(`pitfall ${definition.name} needs either "uses" or "find"`);
	}
	const before = definition.examples.bad[0];
	const after = definition.examples.good[0];
	const info: PitfallInfo = {
		symptom: definition.symptom,
		cause: definition.cause,
		fix: definition.fix,
		evidence: definition.evidence,
	};
	if (definition.autofix) info.autofix = definition.autofix;
	if (before && after) info.recipe = { before: before.code.trim(), after: after.code.trim() };

	const meta: Omit<RuleMeta, "layer"> = {
		id: `${PITFALL_PREFIX}${definition.name}`,
		category: "pitfall",
		severity: definition.severity,
		title: definition.title,
		description: {
			ja: `${definition.symptom.ja}${definition.cause.ja}`,
			en: `${definition.symptom.en} ${definition.cause.en}`,
		},
		pitfall: info,
	};
	if (definition.references) meta.references = definition.references;

	const rule = defineRule(meta, (context: SourceRuleContext) => {
		const pitfallContext: PitfallContext = {
			project: context.project,
			report(input) {
				context.report({
					file: input.file,
					node: input.node,
					message: input.message ?? definition.message,
					hint: input.hint ?? definition.fix,
					...(input.severity ? { severity: input.severity } : {}),
					...(input.fix ? { fix: input.fix } : {}),
				});
			},
		};
		if (definition.uses) findUses(definition.uses, pitfallContext);
		definition.find?.(pitfallContext);
		return undefined;
	});
	return { ...definition, id: meta.id, info, rule };
}
