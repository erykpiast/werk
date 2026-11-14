import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

export const root = resolve(import.meta.dir, "..");
const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];

export function tmp(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-w-")));
}

export function check(ok: boolean, msg: string) {
	if (!ok) {
		console.error("FAIL: " + msg);
		process.exit(1);
	}
}

export type Proj = { dir: string; env: Record<string, string> };

/** Runs this checkout's own command line in the project; stdout and stderr are joined. */
export function werk(p: Proj, args: string[]) {
	const r = Bun.spawnSync([...entry, ...args], { cwd: p.dir, env: { ...process.env, ...p.env }, stdout: "pipe", stderr: "pipe" });
	return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
}

export function must(p: Proj, args: string[]) {
	const r = werk(p, args);
	check(r.code === 0, `werk ${args.join(" ")} exits 0, got ${r.code}: ${r.out}`);
	return r.out;
}

export function project(): Proj {
	const p = { dir: tmp(), env: { WERK_USER_DIR: tmp() } };
	must(p, ["init"]);
	return p;
}

export const logLines = (p: Proj) => readFileSync(join(p.dir, ".werk/log.jsonl"), "utf8").trim().split("\n");

export function add(p: Proj, id: string, extra: string[] = [], parent?: string) {
	return must(p, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
}

/** The person accepts a ghost. The accept operation belongs to v0/07; it is called `accept`. */
export function accept(p: Proj, id: string) {
	return must(p, ["accept", id]);
}

/** The card reaches decided through the decide check (v0/08); it is called `decide`. */
export function decide(p: Proj, id: string) {
	return must(p, ["decide", id]);
}

export const show = (p: Proj, id: string) => must(p, ["show", id]);

export const boardPath = (p: Proj) => boardLogPath(join(p.dir, ".werk/log.jsonl"), p.env);

/** Seeds the board log as a plan would: one planned event per ticket. */
export function plan(p: Proj, tickets: { id: string; column: "ready" | "blocked"; reason?: string }[]) {
	const path = boardPath(p);
	mkdirSync(dirname(path), { recursive: true });
	for (const t of tickets) {
		appendFileSync(path, JSON.stringify({ type: "planned", id: t.id, title: `Ticket ${t.id}`, blockers: [], column: t.column, ...(t.reason ? { reason: t.reason } : {}) }) + "\n");
	}
	return path;
}
