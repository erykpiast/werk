// Helpers of the new binder's tests: a project copied from $WERK_BASE, this checkout's own command line, and a server.
import { type ChildProcess, spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

export const root = resolve(import.meta.dir, "..");
const entry = join(root, "src/cli/werk.ts");
const plugin = join(root, "scripts/verbs-plugin.ts");
export const tmp = (prefix = "werk-nb-") => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
export function finish(): never {
	if (failures.length) {
		console.error(`${failures.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}
export function need(ok: unknown, msg: string): void {
	if (!ok) {
		console.error(`FAIL: ${msg}`);
		process.exit(1);
	}
}

export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env))
		if (v !== undefined && !k.startsWith("GIT_") && !k.startsWith("WERK_") && k !== "BUN_OPTIONS") env[k] = v;
	return { ...env, ...extra };
}

function git(cwd: string, ...args: string[]) {
	const r = Bun.spawnSync(["git", ...args], { cwd, env: cleanEnv() });
	need(r.exitCode === 0, `git ${args.join(" ")}: ${r.stderr.toString()}`);
}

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

export type Run = { code: number; out: string; err: string; all: string };
export function werkIn(cwd: string, env: Record<string, string>, ...args: string[]): Run {
	const r = Bun.spawnSync(["bun", "--preload", plugin, entry, ...args], { cwd, env: cleanEnv(env), stdout: "pipe", stderr: "pipe", timeout: 60000 });
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode ?? -1, out, err, all: out + err };
}

/** A copy of the base project, with its own werk folder. */
export function project() {
	const base = process.env.WERK_BASE;
	need(base, "WERK_BASE is not set");
	const dir = join(tmp(), "proj");
	cpSync(base as string, dir, { recursive: true });
	const home = tmp("werk-home-");
	const env = { WERK_USER_DIR: home };
	const mapLog = join(dir, ".werk", "log.jsonl");
	return {
		dir,
		home,
		env,
		mapLog,
		werk: (...args: string[]) => werkIn(dir, env, ...args),
		seedBoard(...events: object[]) {
			const log = boardLogPath(mapLog, env);
			mkdirSync(join(log, ".."), { recursive: true });
			for (const e of events) appendFileSync(log, `${JSON.stringify(e)}\n`);
		},
	};
}

export type Serve = { proc: ChildProcess; url: string; output(): string; stop(): Promise<void> };
export async function serve(cwd: string, env: Record<string, string>, entryFile = entry, pluginFile = plugin): Promise<Serve> {
	const proc = spawn("bun", [entryFile, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ BUN_OPTIONS: `--preload ${pluginFile}`, ...env }),
		stdio: ["ignore", "pipe", "pipe"],
		detached: true,
	});
	let output = "";
	proc.stdout?.on("data", (c) => (output += c));
	proc.stderr?.on("data", (c) => (output += c));
	const stop = async () => {
		if (proc.pid === undefined || proc.exitCode !== null) return;
		try {
			process.kill(-proc.pid, "SIGTERM");
		} catch {}
		await Promise.race([new Promise((r) => proc.once("exit", r)), Bun.sleep(5000)]);
		try {
			process.kill(-proc.pid, "SIGKILL");
		} catch {}
	};
	const end = Date.now() + 30000;
	while (Date.now() < end) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) return { proc, url: `http://127.0.0.1:${m[1]}`, output: () => output, stop };
		if (proc.exitCode !== null) break;
		await Bun.sleep(50);
	}
	await stop();
	throw new Error(`serve did not start: ${output}`);
}

/** A copy of this checkout's code that is also a git repository, so it can be the dev checkout. */
export function checkoutCopy() {
	const dir = join(tmp("werk-app-"), "werkcheckout");
	mkdirSync(dir);
	for (const n of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", "client", "vite.config.ts", ".bun-version"])
		if (existsSync(join(root, n))) cpSync(join(root, n), join(dir, n), { recursive: true });
	Bun.spawnSync(["ln", "-s", join(root, "node_modules"), join(dir, "node_modules")]);
	git(dir, "init", "-q", "-b", "main");
	return { dir: realpathSync(dir), entry: join(dir, "src/cli/werk.ts"), plugin: join(dir, "scripts/verbs-plugin.ts") };
}
