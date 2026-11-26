import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Budgets } from "../core/budgets.js";
import type { CheckResult } from "../core/types.js";
import { FileModel } from "./file-model.js";
import { parseSourceFile } from "./parse.js";
import { type ProjectEnvironment, ProjectModel } from "./project-model.js";
import { runSourceRules } from "./rule.js";
import { sourceRules } from "./rules/index.js";
import type { ScanResult } from "./scan.js";

export interface ParseProblem {
	file: string;
	line: number;
	message: string;
}

export interface SourceAuditResult {
	project: ProjectModel;
	checks: CheckResult[];
	parseProblems: ParseProblem[];
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
	try {
		return JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
	} catch {
		return null;
	}
}

interface PackageInfo {
	/** インストール済みのバージョン。なければ package.json に書かれた指定。 */
	version: string | null;
	/** node_modules の中の位置。インストールされていなければ null。 */
	directory: string | null;
}

/** 検査ルートから上へ辿り、パッケージのバージョンを調べる。 */
async function findPackage(root: string, name: string): Promise<PackageInfo> {
	let directory = root;
	let declared: string | null = null;
	for (let depth = 0; depth < 5; depth += 1) {
		const location = path.join(directory, "node_modules", ...name.split("/"));
		const installed = await readJson(path.join(location, "package.json"));
		if (installed && typeof installed.version === "string") {
			return { version: installed.version, directory: location };
		}
		if (declared === null) {
			const manifest = await readJson(path.join(directory, "package.json"));
			for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
				const value = (manifest?.[field] as Record<string, string> | undefined)?.[name];
				if (typeof value === "string") {
					declared = value;
					break;
				}
			}
		}
		const parent = path.dirname(directory);
		if (parent === directory) break;
		directory = parent;
	}
	return { version: declared, directory: null };
}

/** インストール済みのThree.jsとReact Three Fiberを調べる。 */
export async function detectEnvironment(root: string): Promise<ProjectEnvironment> {
	const [three, fiber, reactXr] = await Promise.all([
		findPackage(root, "three"),
		findPackage(root, "@react-three/fiber"),
		findPackage(root, "@react-three/xr"),
	]);
	const environment: ProjectEnvironment = {
		threeVersion: three.version,
		vrButtonRequestsHandTracking: null,
		fiberVersion: fiber.version,
		reactXrVersion: reactXr.version,
	};
	if (three.directory !== null) {
		try {
			const button = await readFile(
				path.join(three.directory, "examples", "jsm", "webxr", "VRButton.js"),
				"utf8",
			);
			// 既定の機能リスト（sessionInit の展開より前）に hand-tracking があるか
			const defaults = /optionalFeatures\s*:\s*\[([^\]]*)\]/.exec(button);
			environment.vrButtonRequestsHandTracking = defaults
				? /hand-tracking/.test(defaults[1] ?? "")
				: null;
		} catch {
			environment.vrButtonRequestsHandTracking = null;
		}
	}
	return environment;
}

export async function loadProject(
	scan: ScanResult,
): Promise<{ project: ProjectModel; parseProblems: ParseProblem[] }> {
	const files: FileModel[] = [];
	const parseProblems: ParseProblem[] = [];
	for (const source of scan.sources) {
		const text = await readFile(source.absolute, "utf8");
		const parsed = parseSourceFile(source.relative, text);
		const model = new FileModel(parsed);
		for (const issue of parsed.issues) {
			parseProblems.push({
				file: source.relative,
				line: model.lineOf(issue.offset),
				message: issue.message,
			});
		}
		files.push(model);
	}
	const environment = await detectEnvironment(scan.root);
	return { project: new ProjectModel(files, environment), parseProblems };
}

export async function auditSource(scan: ScanResult, budgets: Budgets): Promise<SourceAuditResult> {
	const { project, parseProblems } = await loadProject(scan);
	const checks = project.usesThree ? runSourceRules(project, sourceRules, budgets) : [];
	return { project, checks, parseProblems };
}

/** ファイルを読まずに、メモリー上のソースを検査する（テストやエディター連携用）。 */
export function auditSources(
	sources: Array<{ path: string; text: string }>,
	budgets: Budgets,
	environment: ProjectEnvironment = {},
): SourceAuditResult {
	const project = ProjectModel.fromSources(sources, environment);
	const parseProblems: ParseProblem[] = [];
	for (const file of project.files) {
		for (const issue of file.parsed.issues) {
			parseProblems.push({
				file: file.path,
				line: file.lineOf(issue.offset),
				message: issue.message,
			});
		}
	}
	return { project, checks: runSourceRules(project, sourceRules, budgets), parseProblems };
}
