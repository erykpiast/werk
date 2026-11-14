import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";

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

/** Runs this checkout's own command line in `cwd`; stdout and stderr are joined. */
export function werk(cwd: string, args: string[], env: Record<string, string> = {}) {
	const clean: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "WERK_LOG") clean[k] = v;
	const p = Bun.spawnSync([...entry, ...args], { cwd, env: { ...clean, ...env }, stdout: "pipe", stderr: "pipe", timeout: 60000 });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

export function project(): string {
	const d = tmp();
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

/** The person accepts a ghost. */
export function accept(d: string, id: string) {
	return must(d, ["accept", id, "--actor", "you"]);
}

export function show(d: string, id: string) {
	return must(d, ["show", id]);
}

/** A board with tickets, written the way the board log is written; the user folder is a scratch one. */
export function boardProject(planned: { id: string; column?: string; reason?: string }[]) {
	const d = project();
	const home = tmp("werk-heldout-w-home-");
	const key = createHash("sha256").update(join(realpathSync(d), ".werk", "log.jsonl")).digest("hex").slice(0, 12);
	const path = join(home, "boards", `${key}.jsonl`);
	mkdirSync(dirname(path), { recursive: true });
	for (const t of planned) {
		appendFileSync(path, JSON.stringify({ type: "planned", id: t.id, title: `T ${t.id}`, blockers: [], column: t.column ?? "ready", ...(t.reason ? { reason: t.reason } : {}) }) + "\n");
	}
	const env = { WERK_USER_DIR: home };
	return { d, env, path, t: (args: string[]) => werk(d, ["ticket", ...args], env) };
}
