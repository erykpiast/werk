// Helpers of steps 01 and 02: a copy of this checkout that make can run in without installing packages.
import { chmodSync, copyFileSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkoutCopy, cleanEnv, root, tmp } from "./lib.ts";

/** A git repository holding this checkout's files; its package files are older than the install stamp. */
export function makeCopy(): string {
	const dir = checkoutCopy();
	for (const f of [".gitignore", "bun.lock", "playwright.config.ts", "README.md", "AGENTS.md", "CLAUDE.md"]) {
		copyFileSync(join(root, f), join(dir, f));
	}
	mkdirSync(join(dir, ".claude"), { recursive: true });
	copyFileSync(join(root, ".claude/settings.json"), join(dir, ".claude/settings.json"));
	const old = new Date("2020-01-01T00:00:00Z");
	for (const f of ["package.json", "bun.lock"]) utimesSync(join(dir, f), old, old);
	return dir;
}

/** Writes a file in a folder, with its parent folders. */
export function put(dir: string, rel: string, text: string) {
	const p = join(dir, rel);
	mkdirSync(dirname(p), { recursive: true });
	writeFileSync(p, text);
}

/** A folder with a `bun` that logs each call to a file and then runs the real Bun. Returns the folder and the log. */
export function loggingBun(): { bin: string; log: string } {
	const bin = tmp();
	const log = join(tmp(), "bun-calls.log");
	const real = Bun.which("bun") ?? process.execPath;
	writeFileSync(join(bin, "bun"), `#!/bin/sh\necho "$@" >> "${log}"\nexec "${real}" "$@"\n`);
	chmodSync(join(bin, "bun"), 0o755);
	writeFileSync(log, "");
	return { bin, log };
}

export function make(dir: string, args: string[], bin?: string, timeout = 300000) {
	const env = cleanEnv({ CI: "true" });
	if (bin) env.PATH = `${bin}:${env.PATH}`;
	const r = Bun.spawnSync(["make", ...args], { cwd: dir, env, stdout: "pipe", stderr: "pipe", timeout });
	return { code: r.exitCode as number, out: r.stdout.toString() + r.stderr.toString() };
}

export const read = (dir: string, rel: string) => readFileSync(join(dir, rel), "utf8");

/** A pure file of `n` statements, each on its own line, inside one function `name`. */
export function pureSource(name: string, n: number): string {
	const lines = Array.from({ length: n }, (_, i) => `\tconst v${i} = ${i};`);
	return `export function ${name}() {\n${lines.join("\n")}\n\treturn v0;\n}\n`;
}
/** A copy whose pure-file list holds exactly `files`. */
export function coverageCopy(files: string[]): string {
	const dir = makeCopy();
	put(dir, "scripts/coverage/pure-files.txt", `${files.join("\n")}\n`);
	return dir;
}
/** The report line of one file: the percent and the whole line. */
export function lineOf(out: string, file: string): { percent: number; line: string } | undefined {
	const line = out.split("\n").find((l) => l.includes(` ${file}`) && /\d+\.\d%/.test(l));
	if (!line) return undefined;
	return { percent: Number(/(\d+\.\d)%/.exec(line)?.[1]), line };
}
