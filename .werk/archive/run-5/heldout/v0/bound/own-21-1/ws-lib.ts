// Node-only helpers of the 21 and 33 browser tests: a copy of the base project, its board log, and `werk serve` of this checkout's code.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { ticketsDirOf } from "../src/board/session.ts";

const root = resolve(import.meta.dirname ?? __dirname, "..");

// The client is built into a scratch copy of this checkout's code, so no file outside this folder changes.
// (In dev mode the page names a script address that does not exist, so the built client is the one that runs.)
function appCopy(): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-app-")));
	for (const f of ["src", "client", "scripts", "vite.config.ts", "package.json", "tsconfig.json", "bunfig.toml", ".bun-version"]) {
		if (existsSync(join(root, f))) cpSync(join(root, f), join(dir, f), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	const b = spawnSync("bun", ["scripts/build-client.ts"], { cwd: dir, env: cleanEnv({}), encoding: "utf8" });
	if (b.status !== 0) throw new Error(`the client did not build: ${b.stdout}${b.stderr}`);
	return dir;
}
const app = appCopy();
const entry = join(app, "src/cli/werk.ts");
const plugin = join(app, "scripts/verbs-plugin.ts");

function cleanEnv(extra: Record<string, string>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_") && k !== "BUN_OPTIONS") out[k] = v;
	}
	return { ...out, ...extra };
}

export type Card = { id: string; title?: string; why?: string; body?: string; parent?: string; kind?: string; ghost?: boolean; who?: string };

export type Site = {
	dir: string;
	home: string;
	url: string;
	name: string;
	token(): Promise<string>;
	werk(...args: string[]): { code: number; out: string };
	/** Appends events to the project's board log, as the loops would. */
	board(...events: object[]): void;
	ticketFile(subtree: string, name: string, text: string): void;
	/** Writes a session log beside the board log and returns the relative path. */
	sessionLog(name: string, text: string): string;
	mapUrl(id?: string): string;
	boardUrl(): string;
	stop(): void;
};

export async function site(cards: Card[] = []): Promise<Site> {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) throw new Error("WERK_BASE is not set to a base project");
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "werk-ws-")));
	const dir = join(parent, "proj");
	cpSync(base, dir, { recursive: true });
	const home = realpathSync(mkdtempSync(join(tmpdir(), "werk-home-")));
	const werk = (...args: string[]) => {
		const r = spawnSync("bun", ["--preload", plugin, entry, ...args], { cwd: dir, env: cleanEnv({ WERK_USER_DIR: home }), encoding: "utf8" });
		return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
	};
	for (const c of cards) {
		const args = ["add", c.id, "--title", c.title ?? `Title of ${c.id}`, "--kind", c.kind ?? "card"];
		if (c.why) args.push("--why", c.why);
		if (c.body) args.push("--body", c.body);
		if (c.parent) args.push("--parent", c.parent);
		if (c.who) args.push("--who", c.who);
		const a = werk(...args);
		if (a.code !== 0) throw new Error(`add ${c.id}: ${a.out}`);
		if (c.ghost) continue;
		const b = werk("accept", c.id, "--actor", "you");
		if (b.code !== 0) throw new Error(`accept ${c.id}: ${b.out}`);
	}
	const proc: ChildProcess = spawn("bun", [entry, "serve", "--port", "0"], {
		cwd: dir,
		env: cleanEnv({ WERK_USER_DIR: home, BUN_OPTIONS: `--preload ${plugin}`, WERK_OPEN: "true" }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => {
		out += c;
	});
	proc.stderr?.on("data", (c) => {
		out += c;
	});
	let port = "";
	for (let i = 0; i < 1200 && !port; i++) {
		port = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? "";
		if (!port && proc.exitCode !== null) break;
		if (!port) await new Promise((r) => setTimeout(r, 50));
	}
	if (!port) throw new Error(`werk serve did not start: ${out}`);
	const url = `http://127.0.0.1:${port}`;
	const mapLog = join(dir, ".werk", "log.jsonl");
	const boardPath = () => boardLogPath(mapLog, { WERK_USER_DIR: home });
	return {
		dir,
		home,
		url,
		name: "proj",
		async token() {
			const html = await (await fetch(`${url}/p/proj/`)).text();
			return html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
		},
		werk,
		board(...events) {
			const path = boardPath();
			mkdirSync(dirname(path), { recursive: true });
			appendFileSync(path, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
		},
		ticketFile(subtree, name, text) {
			const folder = join(ticketsDirOf(boardPath()), subtree);
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, name), text);
		},
		sessionLog(name, text) {
			const path = join(home, "boards", name);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, text);
			return name;
		},
		mapUrl: (id) => `${url}/p/proj/map${id === undefined ? "" : `/${encodeURIComponent(id)}`}`,
		boardUrl: () => `${url}/p/proj/board`,
		stop() {
			const kids = spawnSync("pgrep", ["-P", String(proc.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
			proc.kill("SIGTERM");
			for (const k of kids) {
				try {
					process.kill(Number(k), "SIGKILL");
				} catch {}
			}
		},
	};
}

export const planned = (id: string, title: string, extra: object = {}) => ({ type: "planned", id, title, blockers: [], column: "ready", ...extra });
export const moved = (id: string, to: string) => ({ type: "moved", id, to, actor: "loop" });

export function ticketText(over: Partial<{ title: string; cites: string; build: string; criteria: string; checks: string }> = {}): string {
	const v = { title: "A ticket", cites: "map-reopen", build: "Build the thing.", criteria: "- [ ] It works.", checks: "- `make test`", ...over };
	return `title: ${v.title}\ncites: ${v.cites}\nblocked_by: \nstories: 1\ntouches: board\n\n## What to build\n\n${v.build}\n\n## Acceptance criteria\n\n${v.criteria}\n\n## Checks\n\n${v.checks}\n`;
}
