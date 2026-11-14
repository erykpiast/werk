import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

export const root = resolve(import.meta.dir, "..");
const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];

export function tmp(prefix = "werk-heldout-w-"): string {
	return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

export function check(ok: boolean, msg: string) {
	if (!ok) {
		console.error("FAIL: " + msg);
		process.exit(1);
	}
}

/** The environment without the settings of any werk that may run this test. */
export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("WERK_")) env[k] = v;
	return { ...env, ...extra };
}

/** One per-user folder per test, so no test touches the real one. */
export const userDir = tmp("werk-heldout-w-user-");

/** Runs this checkout's own command line in `cwd`; stdout and stderr are joined. */
export function werk(cwd: string, args: string[], env: Record<string, string> = {}) {
	const p = Bun.spawnSync([...entry, ...args], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: userDir, ...env }),
		stdout: "pipe",
		stderr: "pipe",
		timeout: 60000,
	});
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

export function gitInit(d: string) {
	Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: d });
}

/** A scratch git folder with a map created by `werk init`. */
export function project(): string {
	const d = tmp();
	gitInit(d);
	const r = werk(d, ["init"]);
	check(r.code === 0, "werk init: " + r.out);
	return d;
}

export const logLines = (d: string) => readFileSync(join(d, ".werk/log.jsonl"), "utf8").trim().split("\n");

export function must(d: string, args: string[]) {
	const r = werk(d, args);
	check(r.code === 0, `werk ${args.join(" ")} exits 0, got ${r.code}: ${r.out}`);
	return r.out;
}

export function add(d: string, id: string, extra: string[] = [], parent?: string) {
	return must(d, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
}

/** The person accepts a ghost (v0/07 owns the operation; it is called `accept`). */
export function accept(d: string, id: string) {
	return must(d, ["accept", id]);
}

/** A card reaches decided through the four-fact check (v0/08); the operation is called `decide`. */
export function decide(d: string, id: string) {
	return must(d, ["decide", id]);
}

export const show = (d: string, id: string) => must(d, ["show", id]);

/** The board log of the project; a plan (v0/40) is not built, so a test writes the planned lines as a plan would. */
export function boardLog(d: string): string {
	return boardLogPath(join(d, ".werk", "log.jsonl"), { WERK_USER_DIR: userDir });
}

export function boardAppend(d: string, event: object) {
	const path = boardLog(d);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, JSON.stringify(event) + "\n");
}

export function planTicket(d: string, id: string, extra: object = {}) {
	boardAppend(d, { type: "planned", id, title: `Title ${id}`, blockers: [], column: "ready", ...extra });
}
