// Helpers of the slice D tests (12.x to 15.x), on top of t9-lib.ts.
import { type ChildProcess, spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Proj, cleanEnv, must, root, tmp, werk } from "./t9-lib.ts";

export const entry = join(root, "src/cli/werk.ts");
export const plugin = join(root, "scripts/verbs-plugin.ts");

/** Adds a card and has the person accept it. */
export function card(p: Proj, id: string, extra: string[] = []): void {
	const a = werk(p, ["add", id, "--title", `Title of ${id}`, ...extra]);
	must(a.code === 0, `add ${id}: ${a.all}`);
	const b = werk(p, ["accept", id, "--actor", "you"]);
	must(b.code === 0, `accept ${id}: ${b.all}`);
}
/** A real card decided by me with a revisit criterion. */
export function decided(p: Proj, id: string, extra: string[] = []): void {
	card(p, id, ["--who", "me", ...extra]);
	must(werk(p, ["kill", id, "--form", "revisit"]).code === 0, `kill ${id}`);
	const s = werk(p, ["status", id, "decided"]);
	must(s.code === 0, `decide ${id}: ${s.all}`);
}
export const show = (p: Proj, id: string): string => werk(p, ["show", id]).all;

export type Row = { speaker?: string; time?: string; session?: string; kind: string; text: string };
export const spoken = (text: string, speaker = "person"): Row => ({ speaker, time: "2026-01-01T00:00:00Z", session: "6ae61be7", kind: "spoken", text });
/** Writes a chat log by hand into the copy of the base project. */
export function chat(p: Proj, name: string, rows: Row[]): void {
	const folder = join(p.dir, ".werk", "chats");
	mkdirSync(folder, { recursive: true });
	appendFileSync(join(folder, `${name}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
}
export const quoted = (p: Proj): number => (readFileSync(p.log, "utf8").match(/"type":"quoted"/g) ?? []).length;

// ---- the server ----
export type Serve = { proc: ChildProcess; port: number; url: string; output(): string; stop(): Promise<void> };
const live: ChildProcess[] = [];
process.on("exit", () => {
	for (const c of live) {
		try {
			c.kill("SIGKILL");
		} catch {}
	}
});

export type ServeOpts = { args?: string[]; entryPath?: string; preloadByOptions?: boolean; pluginPath?: string };
/** Starts `werk serve` and waits for the address it prints. A copy of the source has its own bunfig preload; the checkout served from a project folder gets it from BUN_OPTIONS. */
export async function serve(cwd: string, env: Record<string, string>, o: ServeOpts = {}): Promise<Serve> {
	const e = { ...env, ...(o.preloadByOptions === false ? {} : { BUN_OPTIONS: `--preload ${o.pluginPath ?? plugin}` }) };
	const proc = spawn("bun", [o.entryPath ?? entry, "serve", ...(o.args ?? ["--port", "0"])], { cwd, env: cleanEnv(e), stdio: ["ignore", "pipe", "pipe"] });
	live.push(proc);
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
		console.error(`FAIL: werk serve did not start (exit ${proc.exitCode}): ${output}`);
		process.exit(1);
	}
	return s;
}

const COPIED = ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "client"];
const TEST_ROUTES = `import type { Route } from "./handler.ts";
export const testRoutes: Route[] = [
	{ method: "POST", path: "/test/change", handle: () => { state++; return new Response("changed " + state); } },
	{ method: "GET", path: "/test/state", handle: () => new Response(String(state)) },
	{ method: "POST", path: "/test/throw", handle: () => { throw new Error("boom"); } },
	{ method: "GET", path: "/test/answer", handle: () => new Response("answer-one:" + process.pid) },
];
let state = 0;
`;
/** A copy of this checkout's source with test routes on the server: a git repository that serves itself. */
export function appCopy(): string {
	const dir = tmp();
	for (const n of COPIED) if (existsSync(join(root, n))) cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	writeFileSync(join(dir, "src/server/test-routes.ts"), TEST_ROUTES);
	const live = join(dir, "src/server/live.ts");
	let l = readFileSync(live, "utf8");
	const marker = "routes: [pageRoute(live.token), ...extra]";
	if (!l.includes(marker)) throw new Error("live.ts has no routes list to add the test routes to");
	l = l.replace(marker, "routes: [pageRoute(live.token), ...testRoutes, ...extra]");
	l = `import { testRoutes } from "./test-routes.ts";\n${l}`;
	writeFileSync(live, l);
	Bun.spawnSync(["git", "init", "-q", dir]);
	return dir;
}

export async function tokenOf(url: string): Promise<string> {
	const html = await (await fetch(url)).text();
	const t = html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1];
	if (!t) throw new Error(`no token in the page: ${html}`);
	return t;
}

function descendants(pid: number): number[] {
	const kids = Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
	return kids.flatMap((k) => [k, ...descendants(k)]);
}
export async function stopProc(proc: ChildProcess): Promise<void> {
	if (proc.pid === undefined) return;
	const kids = descendants(proc.pid);
	const exited = new Promise<void>((r) => proc.once("exit", () => r()));
	if (proc.exitCode === null) proc.kill("SIGTERM");
	await Promise.race([exited, Bun.sleep(3000)]);
	for (const k of kids) {
		try {
			process.kill(k, "SIGKILL");
		} catch {}
	}
	try {
		proc.kill("SIGKILL");
	} catch {}
}
export { writeFileSync };

/** A real card with its own title, decided by me with a revisit criterion when `decide` is set. */
export function titled(p: Proj, id: string, title: string, extra: string[], decide = false): void {
	const a = werk(p, ["add", id, "--title", title, ...(decide ? ["--who", "me"] : []), ...extra]);
	must(a.code === 0, `add ${id}: ${a.all}`);
	const b = werk(p, ["accept", id, "--actor", "you"]);
	must(b.code === 0, `accept ${id}: ${b.all}`);
	if (decide) {
		must(werk(p, ["kill", id, "--form", "revisit"]).code === 0, `kill ${id}`);
		const s = werk(p, ["status", id, "decided"]);
		must(s.code === 0, `decide ${id}: ${s.all}`);
	}
}

/** Serves a copy of the source from the copy's own folder. */
export function serveCopy(app: string, env: Record<string, string>, args: string[] = ["--port", "0"]): Promise<Serve> {
	return serve(app, env, { preloadByOptions: false, entryPath: join(app, "src/cli/werk.ts"), args });
}

/** Runs `werk serve` to its end (a start that hands its folder to a running server). */
export function serveOnce(cwd: string, env: Record<string, string>, args: string[] = ["--port", "0"], timeout = 40000): { code: number; out: string } {
	const r = Bun.spawnSync(["bun", entry, "serve", ...args], {
		cwd,
		env: cleanEnv({ ...env, BUN_OPTIONS: `--preload ${plugin}` }),
		stdout: "pipe",
		stderr: "pipe",
		timeout,
	});
	return { code: r.exitCode as number, out: r.stdout.toString() + r.stderr.toString() };
}
