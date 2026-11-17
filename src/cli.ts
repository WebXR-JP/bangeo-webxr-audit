#!/usr/bin/env node
import { runCli } from "./cli/run.js";

runCli(process.argv.slice(2), {
	stdout: (text) => process.stdout.write(text),
	stderr: (text) => process.stderr.write(text),
	isTTY: Boolean(process.stdout.isTTY),
	env: process.env,
	cwd: process.cwd(),
}).then(
	(code) => {
		process.exitCode = code;
	},
	(error) => {
		process.stderr.write(
			`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
		);
		process.exitCode = 2;
	},
);
