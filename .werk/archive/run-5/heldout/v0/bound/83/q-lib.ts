import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

export const root = resolve(import.meta.dir, "..");
const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];

export function tmp(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-q-")));
}

const failures: string[] = [];
/** Records a failed check and goes on, so one run reports every broken part of a step. */
export function ok(cond: boolean, msg: string) {
	if (!cond) {
		failures.push(msg);
		console.error("FAIL: " + msg);
	}
	return cond;
}
export function done(): never {
	process.exit(failures.length === 0 ? 0 : 1);
}
/** A failed check that stops the test, for a step that later checks depend on. */
export function must(cond: boolean, msg: string) {
	if (!ok(cond, msg)) process.exit(1);
}

/** The environment a run of this checkout's command line gets: no werk or git settings of the caller. */
export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined || k.startsWith("WERK_") || k.startsWith("GIT_")) continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}

export type Proj = { dir: string; u: string; log: string };

/** A scratch project with its own per-user folder; `init` makes the two top cards. */
export function project(init = true): Proj {
	const dir = tmp();
	const u = tmp();
	Bun.spawnSync(["git", "init", "-q", dir]);
	const p = { dir, u, log: join(dir, ".werk/log.jsonl") };
	if (init) run(p, ["init"], 0);
	return p;
}

/** Runs this checkout's own command line from the scratch project; stdout and stderr are kept apart. */
export function werk(p: Proj, args: string[], extraEnv: Record<string, string> = {}) {
	const r = Bun.spawnSync([...entry, ...args], {
		cwd: p.dir,
		env: cleanEnv({ WERK_USER_DIR: p.u, ...extraEnv }),
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode as number, out, err, all: out + err };
}

/** Runs a setup call that must succeed. */
export function run(p: Proj, args: string[], code = 0) {
	const r = werk(p, args);
	must(r.code === code, `setup: werk ${args.join(" ")} exits ${code}, got ${r.code}: ${r.all}`);
	return r;
}

export const logLines = (p: Proj) => readFileSync(p.log, "utf8").split("\n").filter(Boolean);

/** Adds a card as a ghost and accepts it as the person. */
export function real(p: Proj, id: string, parent?: string, extra: string[] = []) {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
	run(p, ["accept", id, "--actor", "you"]);
}
export function ghost(p: Proj, id: string, parent?: string, extra: string[] = []) {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
}

export const show = (p: Proj, id: string) => werk(p, ["show", id]);

/** The board log of the project, in the person's werk folder. */
export const boardPath = (p: Proj) => boardLogPath(p.log, { WERK_USER_DIR: p.u });

/** Writes board events the way the planning stage does; the product has no command for this. */
export function seedBoard(p: Proj, events: object[]) {
	const path = boardPath(p);
	mkdirSync(join(path, ".."), { recursive: true });
	appendFileSync(path, events.map((e) => JSON.stringify(e) + "\n").join(""));
}
export const planned = (id: string, column: "ready" | "blocked" = "ready", reason?: string, title = `Ticket ${id}`) => ({
	type: "planned", id, title, blockers: [], column, ...(reason ? { reason } : {}),
});
/** A ticket that has gone through a build and a merge: planned, building, merging, done. */
export const doneTicket = (id: string) => [
	planned(id),
	{ type: "moved", id, to: "building", actor: "agent" },
	{ type: "moved", id, to: "merging", actor: "agent" },
	{ type: "moved", id, to: "done", actor: "agent" },
];

/** The lines under one column header of `ticket list`. */
export function section(list: string, header: string): string[] {
	const lines = list.split("\n");
	const at = lines.findIndex((l) => l.startsWith(`${header} (`));
	if (at === -1) return [];
	const out: string[] = [];
	for (const l of lines.slice(at + 1)) {
		if (!l.startsWith("  ")) break;
		out.push(l);
	}
	return out;
}

export function git(cwd: string, args: string[]) {
	const r = Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd, env: cleanEnv(), stdout: "pipe", stderr: "pipe" });
	return { code: r.exitCode, out: r.stdout.toString().trim() };
}
export function repo(branch = "main", commit = true): string {
	const d = tmp();
	git(d, ["init", "-q", "-b", branch]);
	if (commit) {
		writeFileSync(join(d, "f.txt"), "x");
		git(d, ["add", "."]);
		git(d, ["commit", "-q", "-m", "first"]);
	}
	return d;
}

const COPIED = ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "Makefile", "client"];
/** A copy of this checkout's source: a git repository that can be served as a project and run as the command line. */
export function appCopy(git_ = true): { dir: string; entry: string } {
	const dir = tmp();
	for (const n of COPIED) cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	if (git_) git(dir, ["init", "-q", "-b", "main"]);
	return { dir, entry: join(dir, "src/cli/werk.ts") };
}
