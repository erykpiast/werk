// Shared helpers of the binder's tests. Every test copies $WERK_BASE (made by setup.sh) into its own folder.
import { cpSync, mkdtempSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..", "..");
export const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];

export function tmp(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-v-")));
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
/** Ends the test: exit 0 only when every check held. */
export function done(): never {
	process.exit(failures.length === 0 ? 0 : 1);
}
/** A failed check that stops the test, for a step whose later checks depend on it. */
export function must(cond: boolean, msg: string) {
	if (!ok(cond, msg)) process.exit(1);
}

/** The caller's environment without werk, agent and git settings. */
export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined || k.startsWith("WERK_") || k.startsWith("GIT_") || k.startsWith("CLAUDE")) continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}

export type Proj = { dir: string; u: string; log: string };

/** A copy of the base project ($WERK_BASE: git repository with `werk init` run), with its own per-user folder. */
export function project(): Proj {
	const base = process.env.WERK_BASE;
	if (!base) {
		console.error("WERK_BASE is not set");
		process.exit(1);
	}
	const dir = tmp();
	cpSync(base, dir, { recursive: true });
	return { dir, u: tmp(), log: join(dir, ".werk/log.jsonl") };
}
/** An empty git repository with no map, with its own per-user folder. */
export function bareProject(): Proj {
	const dir = tmp();
	Bun.spawnSync(["git", "init", "-q", dir]);
	return { dir, u: tmp(), log: join(dir, ".werk/log.jsonl") };
}

/** Runs this checkout's own command line in a project's folder (or `cwd`). */
export function werk(p: Proj, args: string[], extraEnv: Record<string, string> = {}, cwd?: string, stdin?: string) {
	const r = Bun.spawnSync([...entry, ...args], {
		cwd: cwd ?? p.dir,
		env: cleanEnv({ WERK_USER_DIR: p.u, ...extraEnv }),
		stdout: "pipe",
		stderr: "pipe",
		stdin: stdin === undefined ? undefined : Buffer.from(stdin),
	});
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode as number, out, err, all: out + err };
}
/** A setup call that must succeed. */
export function run(p: Proj, args: string[], code = 0) {
	const r = werk(p, args);
	must(r.code === code, `setup: werk ${args.join(" ")} exits ${code}, got ${r.code}: ${r.all}`);
	return r;
}
export const logLines = (p: Proj) => readFileSync(p.log, "utf8").split("\n").filter(Boolean);

export function git(cwd: string, args: string[]) {
	const r = Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], {
		cwd,
		env: cleanEnv(),
		stdout: "pipe",
		stderr: "pipe",
	});
	return { code: r.exitCode, out: r.stdout.toString().trim() };
}

const COPIED = ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "Makefile", "biome.json", "client", "tests"];
/** A copy of this checkout (git repository on main, node_modules linked) for tests that edit the source or run make. */
export function checkoutCopy(): string {
	const dir = tmp();
	for (const n of COPIED) {
		try {
			cpSync(join(root, n), join(dir, n), { recursive: true });
		} catch {}
	}
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, ["init", "-q", "-b", "main"]);
	return dir;
}
