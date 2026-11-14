// Shared helpers of the binder's tests (prefix t9-). Every test copies $WERK_BASE and works in the copy.
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];

export function tmp(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-t9-")));
}

const failures: string[] = [];
/** Records a failed check and goes on, so one run reports every broken part of a step. */
export function ok(cond: boolean, msg: string): boolean {
	if (!cond) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return cond;
}
/** Ends the test: exit 0 only when every check held. */
export function done(): never {
	process.exit(failures.length === 0 ? 0 : 1);
}
/** A failed check that stops the test at once, for a step that later checks depend on. */
export function must(cond: boolean, msg: string): void {
	if (!ok(cond, msg)) process.exit(1);
}

/** The caller's environment without werk, git or agent settings. */
export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined) continue;
		if (k.startsWith("WERK_") || k.startsWith("GIT_") || k.startsWith("CLAUDE")) continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}

export type Proj = { dir: string; u: string; log: string };

/** A copy of the base project (the one `setup.sh` built), with its own per-user folder. */
export function project(): Proj {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(base)) throw new Error("WERK_BASE must name the base project");
	const dir = tmp();
	cpSync(base, dir, { recursive: true });
	return { dir, u: tmp(), log: join(dir, ".werk/log.jsonl") };
}

/** A scratch git repository with no map. */
export function bareRepo(): Proj {
	const dir = tmp();
	Bun.spawnSync(["git", "init", "-q", dir]);
	return { dir, u: tmp(), log: join(dir, ".werk/log.jsonl") };
}

export type Out = { code: number; out: string; err: string; all: string };

/** Runs this checkout's own command line from the project folder. */
export function werk(p: Proj, args: string[], opts: { env?: Record<string, string>; cwd?: string; stdin?: string } = {}): Out {
	const r = Bun.spawnSync([...entry, ...args], {
		cwd: opts.cwd ?? p.dir,
		env: cleanEnv({ WERK_USER_DIR: p.u, ...opts.env }),
		stdin: opts.stdin === undefined ? undefined : Buffer.from(opts.stdin),
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode as number, out, err, all: out + err };
}

/** A setup call that must succeed. */
export function run(p: Proj, args: string[], code = 0): Out {
	const r = werk(p, args);
	must(r.code === code, `setup: werk ${args.join(" ")} exits ${code}, got ${r.code}: ${r.all}`);
	return r;
}

export const logLines = (p: Proj): string[] => (existsSync(p.log) ? readFileSync(p.log, "utf8").split("\n").filter(Boolean) : []);

/** Runs git in a folder with a fixed identity. */
export function git(dir: string, args: string[]): Out {
	const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, env: cleanEnv(), stdout: "pipe", stderr: "pipe" });
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode as number, out, err, all: out + err };
}
