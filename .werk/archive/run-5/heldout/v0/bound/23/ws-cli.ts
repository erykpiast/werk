// Helpers of the command-line tests of the 15, 35 and 39 steps: a copy of the base project, and this checkout's own command line.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

export const root = resolve(import.meta.dir, "..");
export const entry = join(root, "src/cli/werk.ts");
export const plugin = join(root, "scripts/verbs-plugin.ts");
export { readFileSync, writeFileSync };

const fails: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		fails.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
export function need(ok: unknown, msg: string): void {
	if (!ok) {
		console.error(`FAIL: ${msg}`);
		process.exit(1);
	}
}
export function finish(): never {
	if (fails.length > 0) {
		console.error(`${fails.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}

export const tmp = (prefix = "werk-ws-") => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("GIT_") && !k.startsWith("WERK_") && k !== "BUN_OPTIONS") env[k] = v;
	}
	return { ...env, ...extra };
}

export const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" }).trim();

/** A git repository with a main branch and one commit. */
export function repo(parent: string, name: string): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q", "-b", "main");
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	writeFileSync(join(dir, "f.txt"), "x\n");
	git(dir, "add", ".");
	git(dir, "commit", "-q", "-m", "first");
	return realpathSync(dir);
}

export function werkIn(cwd: string, env: Record<string, string>, ...args: string[]) {
	const r = Bun.spawnSync(["bun", "--preload", plugin, entry, ...args], { cwd, env: cleanEnv(env), stdout: "pipe", stderr: "pipe", timeout: 60000 });
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode ?? -1, out, err, all: out + err };
}

export type Project = { dir: string; home: string; env: Record<string, string>; mapLog: string; werk(...a: string[]): ReturnType<typeof werkIn> };

/** A copy of the base project in a folder of its own. */
export function project(name = "proj"): Project {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not set to a base project");
		process.exit(1);
	}
	const dir = join(tmp(), name);
	cpSync(base, dir, { recursive: true });
	const home = tmp("werk-home-");
	const env = { WERK_USER_DIR: home };
	return { dir: realpathSync(dir), home, env, mapLog: join(dir, ".werk", "log.jsonl"), werk: (...a) => werkIn(dir, env, ...a) };
}

/** Appends board events straight into the project's board log. */
export function seed(p: Project, events: object[]): void {
	const path = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
}
export const planned = (id: string, extra: object = {}) => ({ type: "planned", id, title: `Title ${id}`, blockers: [], column: "ready", ...extra });

const COPIED = ["src", "client", "scripts", "vite.config.ts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version"];
/** A copy of the checkout's code (node_modules linked), a git repository of its own: the werk checkout of dev mode. */
export function checkoutCopy(): { dir: string; entry: string; plugin: string } {
	const dir = tmp("werk-checkout-");
	for (const n of COPIED) if (existsSync(join(root, n))) cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	return { dir, entry: join(dir, "src/cli/werk.ts"), plugin: join(dir, "scripts/verbs-plugin.ts") };
}

export function killTree(proc: ChildProcess | undefined): void {
	if (!proc?.pid) return;
	const kids = (pid: number): number[] =>
		Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number).flatMap((k) => [k, ...kids(k)]);
	for (const k of [...kids(proc.pid), proc.pid]) {
		try {
			process.kill(k, "SIGKILL");
		} catch {}
	}
}

export type Srv = { proc: ChildProcess; url: string; output(): string };
export async function startServe(app: { entry: string; plugin: string }, cwd: string, env: Record<string, string>): Promise<Srv> {
	const proc = spawn("bun", [app.entry, "serve", "--port", "0"], { cwd, env: cleanEnv({ BUN_OPTIONS: `--preload ${app.plugin}`, WERK_OPEN: "true", ...env }), stdio: ["ignore", "pipe", "pipe"] });
	let output = "";
	proc.stdout?.on("data", (c) => (output += c));
	proc.stderr?.on("data", (c) => (output += c));
	for (let i = 0; i < 600; i++) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) return { proc, url: `http://127.0.0.1:${m[1]}`, output: () => output };
		if (proc.exitCode !== null) break;
		await Bun.sleep(50);
	}
	killTree(proc);
	throw new Error(`werk serve did not start: ${output}`);
}
