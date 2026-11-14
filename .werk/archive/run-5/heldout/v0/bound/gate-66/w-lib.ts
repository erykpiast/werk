// Helpers of the held-out tests: every test copies the base project from $WERK_BASE and starts this checkout's own command line.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
export const entry = join(root, "src/cli/werk.ts");
export const plugin = join(root, "scripts/verbs-plugin.ts");
export const real = (p: string) => realpathSync(p);
export const tmp = (prefix = "werk-hs-") => real(mkdtempSync(join(tmpdir(), prefix)));

const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
export function finish(): never {
	if (failures.length > 0) {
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
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("GIT_") && !k.startsWith("WERK_") && k !== "BUN_OPTIONS") env[k] = v;
	}
	return { ...env, ...extra };
}

export function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" }).trim();
}

/** A git repository with a main branch and one commit. */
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
	return real(dir);
}

export type Result = { code: number; out: string; err: string; all: string };

export function werkIn(cwd: string, env: Record<string, string>, ...args: string[]): Result {
	const r = Bun.spawnSync(["bun", "--preload", plugin, entry, ...args], {
		cwd,
		env: cleanEnv(env),
		stdout: "pipe",
		stderr: "pipe",
		timeout: 60000,
	});
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode ?? -1, out, err, all: out + err };
}

export type Project = {
	dir: string;
	home: string;
	env: Record<string, string>;
	mapLog: string;
	werk(...args: string[]): Result;
	show(id: string): string;
	/** Adds a card and has the person accept it. */
	card(id: string, extra?: string[]): void;
	/** A real card decided by me with a revisit criterion. */
	decided(id: string, links?: { to: string; why: string }[], extra?: string[]): void;
};

/** A copy of the base project in a folder of its own. */
export function project(name = "proj"): Project {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not set to a base project");
		process.exit(1);
	}
	const parent = tmp();
	const dir = join(parent, name);
	cpSync(base, dir, { recursive: true });
	const home = tmp("werk-home-");
	const env = { WERK_USER_DIR: home };
	const p: Project = {
		dir: real(dir),
		home,
		env,
		mapLog: join(dir, ".werk", "log.jsonl"),
		werk: (...args) => werkIn(dir, env, ...args),
		show: (id) => werkIn(dir, env, "show", id).all,
		card(id, extra = []) {
			const a = p.werk("add", id, "--title", `Title of ${id}`, ...extra);
			need(a.code === 0, `add ${id}: ${a.all}`);
			const b = p.werk("accept", id, "--actor", "you");
			need(b.code === 0, `accept ${id}: ${b.all}`);
		},
		decided(id, links = [], extra = []) {
			p.card(id, ["--who", "me", ...extra]);
			for (const l of links) {
				const a = p.werk("link", id, l.to, "--type", "depends_on", "--why", l.why);
				need(a.code === 0, `link ${id} ${l.to}: ${a.all}`);
			}
			need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
			const s = p.werk("status", id, "decided");
			need(s.code === 0, `decide ${id}: ${s.all}`);
		},
	};
	return p;
}

// ---- the server ----

export type Serve = { proc: ChildProcess; port: number; url: string; output(): string; stop(): Promise<void> };

export function serveEnv(home: string, extra: Record<string, string> = {}): Record<string, string> {
	return { WERK_USER_DIR: home, BUN_OPTIONS: `--preload ${plugin}`, ...extra };
}

export async function serve(cwd: string, env: Record<string, string>): Promise<Serve> {
	const proc = spawn("bun", [entry, "serve", "--port", "0"], { cwd, env: cleanEnv(env), stdio: ["ignore", "pipe", "pipe"] });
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
		await Bun.sleep(50);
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
	const kids = Bun.spawnSync(["pgrep", "-P", String(proc.pid)]).stdout.toString().split("\n").filter(Boolean);
	const exited = new Promise<void>((r) => proc.once("exit", () => r()));
	if (proc.exitCode === null) proc.kill("SIGTERM");
	await Promise.race([exited, Bun.sleep(4000)]);
	for (const k of kids) {
		try {
			process.kill(Number(k), "SIGKILL");
		} catch {}
	}
	try {
		proc.kill("SIGKILL");
	} catch {}
}

export function runToEnd(cwd: string, env: Record<string, string>, args: string[], ms = 30000) {
	return new Promise<{ code: number | null; out: string; timedOut: boolean }>((resolveRun) => {
		const proc = spawn("bun", [entry, ...args], { cwd, env: cleanEnv(env), stdio: ["ignore", "pipe", "pipe"] });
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

export function opener(dir: string): { program: string; log: string } {
	const log = join(dir, "opened.txt");
	const program = join(dir, "opener.sh");
	writeFileSync(program, `#!/bin/sh\necho "$1" >> "${log}"\n`);
	chmodSync(program, 0o755);
	return { program, log };
}

export async function getJson(url: string): Promise<unknown> {
	const text = await (await fetch(url)).text();
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

export { readFileSync };

/** A real card with its own title; with `decide` a decided card whose who decides is me. */
export function titled(p: Project, id: string, title: string, extra: string[] = [], decide = false): void {
	const a = p.werk("add", id, "--title", title, ...(decide ? ["--who", "me"] : []), ...extra);
	need(a.code === 0, `add ${id}: ${a.all}`);
	need(p.werk("accept", id, "--actor", "you").code === 0, `accept ${id}`);
	if (!decide) return;
	need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.all}`);
}
