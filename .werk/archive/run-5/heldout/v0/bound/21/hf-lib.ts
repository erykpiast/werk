// Helpers of the hf-* held-out tests. Node APIs only, so Bun scripts and Playwright files both load it.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const root = resolve(import.meta.dirname ?? __dirname, "..");
export const entry = join(root, "src/cli/werk.ts");
export const plugin = join(root, "scripts/verbs-plugin.ts");
export const tmp = (prefix = "werk-hf-") => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_") && k !== "BUN_OPTIONS") out[k] = v;
	}
	return { ...out, ...extra };
}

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

export function git(cwd: string, ...args: string[]): string {
	const r = spawnSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" });
	if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
	return r.stdout.trim();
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

export type Run = { code: number; all: string };
export type Project = { dir: string; home: string; mapLog: string; werk(...args: string[]): Run; env: Record<string, string> };

/** A copy of the base project in a folder of its own, with this checkout's command line. */
export function project(name = "proj"): Project {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) throw new Error("WERK_BASE is not set to a base project");
	const dir = join(tmp(), name);
	cpSync(base, dir, { recursive: true });
	const home = tmp("werk-hf-home-");
	const env = { WERK_USER_DIR: home };
	return {
		dir,
		home,
		env,
		mapLog: join(dir, ".werk", "log.jsonl"),
		werk(...args) {
			const r = spawnSync("bun", ["--preload", plugin, entry, ...args], { cwd: dir, env: cleanEnv(env), encoding: "utf8", timeout: 120000 });
			return { code: r.status ?? -1, all: `${r.stdout}${r.stderr}` };
		},
	};
}

export type Card = { id: string; body?: string; parent?: string; ghost?: boolean; depends?: string[] };

/** Adds the cards with the command line; a real card is accepted by the person. */
export function addCards(p: Project, cards: Card[]): void {
	for (const c of cards) {
		const a = p.werk("add", c.id, "--title", `Title of ${c.id}`, ...(c.body ? ["--body", c.body] : []), ...(c.parent ? ["--parent", c.parent] : []));
		// The base map already holds the root cards "what" and "how".
		if (/already taken/.test(a.all)) continue;
		if (a.code !== 0) throw new Error(`add ${c.id}: ${a.all}`);
		if (c.ghost) continue;
		const b = p.werk("accept", c.id, "--actor", "you");
		if (b.code !== 0) throw new Error(`accept ${c.id}: ${b.all}`);
	}
	for (const c of cards)
		for (const d of c.depends ?? []) {
			const l = p.werk("link", c.id, d, "--type", "depends_on", "--why", `why ${d}`);
			if (l.code !== 0) throw new Error(`link ${c.id} ${d}: ${l.all}`);
		}
}

export type Serve = { proc: ChildProcess; port: number; url: string; output(): string; stop(): void };

function killTree(pid: number): void {
	const kids = spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean).map(Number);
	for (const k of kids) killTree(k);
	try {
		process.kill(pid, "SIGKILL");
	} catch {}
}

/** Starts this checkout's `werk serve` on a free port, in `cwd`. */
export async function serve(cwd: string, env: Record<string, string>, extra: Record<string, string> = {}, listenOn = 0): Promise<Serve> {
	const proc = spawn("bun", [entry, "serve", "--port", String(listenOn)], {
		cwd,
		env: cleanEnv({ ...env, BUN_OPTIONS: `--preload ${plugin}`, WERK_OPEN: "true", ...extra }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => {
		out += c;
	});
	proc.stderr?.on("data", (c) => {
		out += c;
	});
	let port = 0;
	for (let i = 0; i < 600 && !port; i++) {
		const m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) port = Number(m[1]);
		else if (proc.exitCode !== null) break;
		else await new Promise((r) => setTimeout(r, 50));
	}
	const stop = () => {
		if (proc.pid) killTree(proc.pid);
	};
	if (!port) {
		stop();
		throw new Error(`werk serve did not start: ${out}`);
	}
	return { proc, port, url: `http://127.0.0.1:${port}`, output: () => out, stop };
}

export const projectName = (dir: string) => dir.split("/").pop() as string;

/** Seeds a planned ticket straight into the board log (the board log has no verb that plans). */
export async function seedPlanned(p: Project, id = "app/01"): Promise<void> {
	const { boardLogPath } = await import("../src/board/log-file.ts");
	const path = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, `${JSON.stringify({ type: "planned", id, title: `Title ${id}`, blockers: [], column: "ready" })}\n`);
}
export { readFileSync, writeFileSync };
