// Helpers of the gk tests: a copy of the base project, this checkout's own command line, and a server with a built client.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname ?? __dirname, "..");
export const entry = join(root, "src/cli/werk.ts");
export const plugin = join(root, "scripts/verbs-plugin.ts");
export const tmp = (p = "gk-") => realpathSync(mkdtempSync(join(tmpdir(), p)));

const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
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
	if (failures.length > 0) {
		console.error(`${failures.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}

export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_") && k !== "BUN_OPTIONS") out[k] = v;
	}
	return { ...out, ...extra };
}

export function git(cwd: string, ...args: string[]): string {
	const r = spawnSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" });
	return `${r.stdout}${r.stderr}`.trim();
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

export type Run = { code: number; out: string };

export function werkIn(cwd: string, home: string, ...args: string[]): Run {
	const r = spawnSync("bun", ["--preload", plugin, entry, ...args], { cwd, env: cleanEnv({ WERK_USER_DIR: home }), encoding: "utf8", timeout: 60000 });
	return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}

export type Proj = { dir: string; home: string; werk(...args: string[]): Run };

/** A copy of the base project made by setup.sh, with its own user folder. */
export function project(name = "proj", home = tmp("gk-home-")): Proj {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not set to a base project");
		process.exit(1);
	}
	const dir = join(tmp(), name);
	cpSync(base, dir, { recursive: true });
	return { dir, home, werk: (...a) => werkIn(dir, home, ...a) };
}

export type Card = {
	id: string;
	title?: string;
	body?: string;
	why?: string;
	parent?: string;
	kind?: string;
	ghost?: boolean;
	extra?: string[];
};

/** Adds each card and has the person accept it, unless it is a ghost. */
export function addCards(p: Proj, cards: Card[]): void {
	for (const c of cards) {
		const args = ["add", c.id, "--title", c.title ?? `Title of ${c.id}`];
		if (c.body) args.push("--body", c.body);
		if (c.why) args.push("--why", c.why);
		if (c.parent) args.push("--parent", c.parent);
		if (c.kind) args.push("--kind", c.kind);
		args.push(...(c.extra ?? []));
		const a = p.werk(...args);
		need(a.code === 0, `add ${c.id}: ${a.out}`);
		if (c.ghost) continue;
		const b = p.werk("accept", c.id, "--actor", "you");
		need(b.code === 0, `accept ${c.id}: ${b.out}`);
	}
}

/** Makes a real card decided: who me, a revisit criterion unless `kill` is false. */
export function decide(p: Proj, id: string, kill = true): void {
	if (kill) need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.out}`);
}

// ---- a server with a built client, from a copy of this checkout ----

const COPIED = ["src", "scripts", "client", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "vite.config.ts"];

export type App = { dir: string; entry: string };

/** A copy of the checkout's source with node_modules linked; a git repository of its own. With `client` the client is built in the copy. */
export function appCopy(client: boolean): App {
	const dir = tmp("gk-app-");
	for (const n of COPIED) if (existsSync(join(root, n))) cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	if (client) {
		const b = spawnSync("bun", ["scripts/build-client.ts"], { cwd: dir, env: cleanEnv(), encoding: "utf8", timeout: 120000 });
		need(b.status === 0, `client build: ${b.stdout}${b.stderr}`);
	}
	return { dir, entry: join(dir, "src/cli/werk.ts") };
}

export type Serve = { proc: ChildProcess; port: number; url: string; output(): string; stop(): void };

export function killTree(proc: ChildProcess | undefined): void {
	if (!proc?.pid) return;
	const walk = (pid: number): number[] => {
		const kids = spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean).map(Number);
		return kids.flatMap((k) => [...walk(k), k]);
	};
	for (const k of [...walk(proc.pid), proc.pid]) {
		try {
			process.kill(k, "SIGKILL");
		} catch {}
	}
}

/** Starts `werk serve --port 0` of the given app in `cwd`; resolves when it names its port. */
export async function serve(app: App, cwd: string, env: Record<string, string>): Promise<Serve> {
	const proc = spawn("bun", [app.entry, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ BUN_OPTIONS: `--preload ${join(app.dir, "scripts/verbs-plugin.ts")}`, WERK_OPEN: "true", ...env }),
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
	for (let i = 0; i < 900 && !port; i++) {
		const m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) port = Number(m[1]);
		else if (proc.exitCode !== null) break;
		else await new Promise((r) => setTimeout(r, 50));
	}
	if (!port) {
		killTree(proc);
		throw new Error(`werk serve did not start: ${out}`);
	}
	return { proc, port, url: `http://127.0.0.1:${port}`, output: () => out, stop: () => killTree(proc) };
}

/** Projects (by folder name) on one server with a built client. */
export type Site = { url: string; projects: Record<string, Proj>; cardUrl(name: string, id: string): string; stop(): void };

export async function site(names: string[], seed: (ps: Record<string, Proj>) => void): Promise<Site> {
	const home = tmp("gk-home-");
	const ps: Record<string, Proj> = {};
	for (const n of names) ps[n] = project(n, home);
	seed(ps);
	const app = appCopy(true);
	const first = names[0] as string;
	const s = await serve(app, (ps[first] as Proj).dir, { WERK_USER_DIR: home });
	// Each other project joins the one running server, as `werk serve` in its folder does.
	for (const n of names.slice(1)) {
		const r = spawnSync("bun", [app.entry, "serve", "--port", "0"], {
			cwd: (ps[n] as Proj).dir,
			env: cleanEnv({ BUN_OPTIONS: `--preload ${join(app.dir, "scripts/verbs-plugin.ts")}`, WERK_OPEN: "true", WERK_USER_DIR: home }),
			encoding: "utf8",
			timeout: 30000,
		});
		need(r.status === 0, `werk serve in ${n} joins the server: ${r.stdout}${r.stderr}`);
	}
	return { url: s.url, projects: ps, cardUrl: (name, id) => `${s.url}/p/${encodeURIComponent(name)}/map/${encodeURIComponent(id)}`, stop: () => s.stop() };
}

/** The number of cards the header names, or undefined when the header names none. */
export async function headerCount(page: import("@playwright/test").Page): Promise<number | undefined> {
	const text = await page.locator("header").first().innerText();
	const m = text.match(/(\d+)\s+cards?\b/i);
	return m ? Number(m[1]) : undefined;
}

/** The search box of the header. */
export const searchBox = (page: import("@playwright/test").Page) =>
	page.locator("header").getByRole("searchbox").or(page.locator('header input[type="search"], header input[placeholder*="earch" i]')).first();
