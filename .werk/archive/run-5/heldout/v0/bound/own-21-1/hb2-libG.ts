// Helpers of group G: a copy of the source as a project, and a serve process with its whole tree.
import { type ChildProcess, spawn } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv, git, repo, root, tmp } from "./hb2-lib.ts";

export { check, finish, need, repo, tmp, git } from "./hb2-lib.ts";

const COPIED = ["src", "scripts", "client", "vite.config.ts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version"];

export type App = { dir: string; entry: string; plugin: string };

/** A copy of the checkout's source (with node_modules linked), a git repository of its own. */
export function appCopy(): App {
	const dir = tmp("hb2-app-");
	for (const n of COPIED) if (existsSync(join(root, n))) cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	return { dir, entry: join(dir, "src/cli/werk.ts"), plugin: join(dir, "scripts/verbs-plugin.ts") };
}

export function opener(dir: string): { program: string; log: string } {
	const log = join(dir, "opened.txt");
	const program = join(dir, "opener.sh");
	writeFileSync(program, `#!/bin/sh\necho "$1" >> "${log}"\n`);
	chmodSync(program, 0o755);
	return { program, log };
}

export function descendants(pid: number): number[] {
	const out: number[] = [];
	const kids = Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
	for (const k of kids) out.push(k, ...descendants(k));
	return out;
}

export function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

export function killTree(proc: ChildProcess | undefined): void {
	if (!proc?.pid) return;
	for (const k of [...descendants(proc.pid), proc.pid]) {
		try {
			process.kill(k, "SIGKILL");
		} catch {}
	}
}

export type Srv = { proc: ChildProcess; port: number; url: string; output(): string };

const live: ChildProcess[] = [];
process.on("exit", () => {
	for (const p of live) killTree(p);
});

export function startServe(app: App, cwd: string, env: Record<string, string>, args: string[] = ["--port", "0"]): Srv & { wait(): Promise<number> } {
	const proc = spawn("bun", [app.entry, "serve", ...args], {
		cwd,
		env: cleanEnv({ BUN_OPTIONS: `--preload ${app.plugin}`, ...env }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	live.push(proc);
	let output = "";
	proc.stdout?.on("data", (c) => (output += c));
	proc.stderr?.on("data", (c) => (output += c));
	const s = {
		proc,
		port: 0,
		url: "",
		output: () => output,
		wait: () => new Promise<number>((r) => (proc.exitCode !== null ? r(proc.exitCode) : proc.once("exit", (c) => r(c ?? -1)))),
	};
	return s;
}

export async function waitListening(s: Srv, ms = 30000): Promise<void> {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		const m = s.output().match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) {
			s.port = Number(m[1]);
			s.url = `http://127.0.0.1:${s.port}`;
			return;
		}
		if (s.proc.exitCode !== null) throw new Error(`serve exited ${s.proc.exitCode}: ${s.output()}`);
		await Bun.sleep(50);
	}
	throw new Error(`serve did not listen: ${s.output()}`);
}

export async function until<T>(read: () => T | Promise<T> | undefined | false, ms = 10000): Promise<T | undefined> {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		try {
			const v = await read();
			if (v) return v as T;
		} catch {}
		await Bun.sleep(50);
	}
	return undefined;
}

export const tokenOf = (html: string) => html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1];

export type PEntry = { name: string; path: string; status: string; dev: boolean; address: string; holder?: { pid: number; port?: number } };
export async function projectList(url: string): Promise<PEntry[]> {
	return (await (await fetch(`${url}/projects`)).json()) as PEntry[];
}

export async function post(url: string, path: string, token: string | undefined, body: unknown, headers: Record<string, string> = {}) {
	return fetch(url + path, {
		method: "POST",
		headers: { "content-type": "application/json", ...(token ? { "x-werk-token": token } : {}), ...headers },
		body: JSON.stringify(body),
	});
}

/** A raw HTTP request with a chosen Host header (fetch forbids it). */
export async function rawRequest(port: number, method: string, path: string, headers: Record<string, string>, body = ""): Promise<{ status: number; text: string }> {
	const lines = [`${method} ${path} HTTP/1.1`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), `content-length: ${Buffer.byteLength(body)}`, "connection: close", "", body];
	return new Promise((resolve, reject) => {
		let buf = "";
		const sock = Bun.connect({
			hostname: "127.0.0.1",
			port,
			socket: {
				open(s) {
					s.write(lines.join("\r\n"));
				},
				data(_s, d) {
					buf += d.toString();
				},
				close() {
					const status = Number(buf.match(/^HTTP\/1\.1 (\d+)/)?.[1] ?? 0);
					resolve({ status, text: buf.split("\r\n\r\n").slice(1).join("\r\n\r\n") });
				},
				error(_s, e) {
					reject(e);
				},
			},
		});
		sock.catch(reject);
	});
}

export { readFileSync, mkdirSync, writeFileSync };
