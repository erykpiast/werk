// Helpers of this binder's tests. Each test makes its own folders with mkdtemp and starts this checkout's own command line.
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "src/cli/werk.ts");
const plugin = join(root, "scripts/verbs-plugin.ts");

export const tmp = (prefix = "bw-") =>
	realpathSync(mkdtempSync(join(tmpdir(), prefix)));

const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
/** Stops at once when the step cannot go on. */
export function need(ok: unknown, msg: string): void {
	if (!ok) {
		console.error(`FAIL: ${msg}`);
		process.exit(1);
	}
}
export function finish(): never {
	if (failures.length > 0) {
		console.error(`${failures.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}

function cleanEnv(extra: Record<string, string>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined) continue;
		if (k.startsWith("GIT_") || k.startsWith("WERK_") || k === "BUN_OPTIONS")
			continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}

export function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, { cwd, env: cleanEnv({}), encoding: "utf8" }).trim();
}

export function repo(parent: string, name: string, commit = true): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q", "-b", "main");
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	if (commit) {
		writeFileSync(join(dir, "f.txt"), "x\n");
		git(dir, "add", ".");
		git(dir, "commit", "-q", "-m", "first");
	}
	return realpathSync(dir);
}

export type Result = { code: number; out: string; err: string };

export function werkIn(cwd: string, env: Record<string, string>, ...args: string[]): Result {
	const r = spawnSync("bun", ["--preload", plugin, entry, ...args], {
		cwd,
		env: cleanEnv(env),
		encoding: "utf8",
		timeout: 60000,
	});
	return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

export type Project = {
	dir: string;
	home: string;
	env: Record<string, string>;
	werk(...args: string[]): Result;
	show(id: string): string;
};

/** A scratch project: a git repository with an initialised map. */
export function project(opts: { init?: boolean } = {}): Project {
	const dir = repo(tmp(), "proj", false);
	const home = tmp("bw-home-");
	const env = { WERK_USER_DIR: home };
	const p: Project = {
		dir,
		home,
		env,
		werk: (...args) => werkIn(dir, env, ...args),
		show: (id) => {
			const r = werkIn(dir, env, "show", id);
			return r.out + r.err;
		},
	};
	if (opts.init !== false) need(p.werk("init").code === 0, "werk init works");
	return p;
}

/** Runs a werk call that must exit 0. */
export function ok(p: Project, ...args: string[]): Result {
	const r = p.werk(...args);
	need(r.code === 0, `werk ${args.join(" ")} exits 0: ${r.err}${r.out}`);
	return r;
}

/** A real card, decided by me, with a revisit criterion and a reason on each depends_on link. */
export function decided(p: Project, id: string, ...basis: string[]): void {
	ok(p, "add", id, "--title", `Title of ${id}`, "--who", "me");
	ok(p, "accept", id, "--actor", "you");
	for (const b of basis) ok(p, "link", id, b, "--type", "depends_on", "--why", `${id} takes ${b}`);
	ok(p, "kill", id, "--form", "revisit");
	ok(p, "status", id, "decided");
}

// ---- the server ----

export type Serve = { proc: ChildProcess; port: number; url: string; output(): string; stop(): Promise<void> };

export async function serve(cwd: string, env: Record<string, string>, entryFile = entry): Promise<Serve> {
	const ownPlugin = join(entryFile, "../../../scripts/verbs-plugin.ts");
	const proc = spawn("bun", [entryFile, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ BUN_OPTIONS: `--preload ${ownPlugin}`, ...env }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let output = "";
	proc.stdout?.on("data", (c) => {
		output += c;
	});
	proc.stderr?.on("data", (c) => {
		output += c;
	});
	const started = Date.now();
	let port = 0;
	while (Date.now() - started < 30000) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) {
			port = Number(m[1]);
			break;
		}
		if (proc.exitCode !== null) break;
		await sleep(50);
	}
	const s: Serve = { proc, port, url: `http://127.0.0.1:${port}`, output: () => output, stop: () => stopProc(proc) };
	if (!port) {
		await s.stop();
		throw new Error(`werk serve did not start (exit ${proc.exitCode}): ${output}`);
	}
	return s;
}

export async function stopProc(proc: ChildProcess): Promise<void> {
	if (proc.pid === undefined) return;
	const kids = spawnSync("pgrep", ["-P", String(proc.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
	const exited = new Promise<void>((r) => proc.once("exit", () => r()));
	if (proc.exitCode === null) proc.kill("SIGTERM");
	await Promise.race([exited, sleep(4000)]);
	for (const k of kids) {
		try {
			process.kill(Number(k), "SIGKILL");
		} catch {}
	}
	try {
		proc.kill("SIGKILL");
	} catch {}
}

/** Runs a start of werk to its end and collects its output. */
export function runToEnd(cwd: string, env: Record<string, string>, args: string[], ms = 30000) {
	return new Promise<{ code: number | null; out: string; timedOut: boolean }>((resolveRun) => {
		const proc = spawn("bun", [entry, ...args], {
			cwd,
			env: cleanEnv({ BUN_OPTIONS: `--preload ${plugin}`, ...env }),
			stdio: ["ignore", "pipe", "pipe"],
		});
		let out = "";
		proc.stdout?.on("data", (c) => {
			out += c;
		});
		proc.stderr?.on("data", (c) => {
			out += c;
		});
		const timer = setTimeout(async () => {
			await stopProc(proc);
			resolveRun({ code: null, out, timedOut: true });
		}, ms);
		proc.on("exit", (code) => {
			clearTimeout(timer);
			resolveRun({ code, out, timedOut: false });
		});
	});
}

/** A program that records its first argument, for the browser opener setting. */
export function opener(dir: string): { program: string; log: string } {
	const log = join(dir, "opened.txt");
	const program = join(dir, "opener.sh");
	writeFileSync(program, `#!/bin/sh\necho "$1" >> "${log}"\n`);
	chmodSync(program, 0o755);
	return { program, log };
}

export async function getJson(url: string): Promise<{ status: number; body: unknown }> {
	const r = await fetch(url);
	const text = await r.text();
	try {
		return { status: r.status, body: JSON.parse(text) };
	} catch {
		return { status: r.status, body: text };
	}
}

/** A copy of this checkout's source that stands in for "the werk checkout", so a dev start writes nothing in the real one. */
export function checkoutCopy(): { dir: string; entry: string } {
	const dir = join(tmp("bw-checkout-"), "werkcopy");
	mkdirSync(dir);
	for (const name of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "client"]) {
		if (existsSync(join(root, name))) cpSync(join(root, name), join(dir, name), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	return { dir: realpathSync(dir), entry: join(dir, "src/cli/werk.ts") };
}

export const readOpened = (log: string) => (existsSync(log) ? readFileSync(log, "utf8") : "").trim().split("\n").filter(Boolean);
