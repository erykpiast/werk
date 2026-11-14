// Node-only helpers for the browser tests: a scratch project, its cards, and this checkout's `werk serve`.
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname ?? __dirname, "..");
const entry = join(root, "src/cli/werk.ts");
const plugin = join(root, "scripts/verbs-plugin.ts");

function env(extra: Record<string, string>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_") && k !== "BUN_OPTIONS") out[k] = v;
	}
	return { ...out, ...extra };
}

export type Card = { id: string; title?: string; body?: string; parent?: string; kind?: string };

export type Site = {
	dir: string;
	home: string;
	url: string;
	name: string;
	werk(...args: string[]): { code: number; out: string };
	cardUrl(id: string): string;
	stop(): void;
};

/** A scratch project with a map, the given real cards, and a running server. */
export async function site(cards: Card[]): Promise<Site> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-site-")));
	const home = realpathSync(mkdtempSync(join(tmpdir(), "werk-home-")));
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env: env({}) });
	const werk = (...args: string[]) => {
		const r = spawnSync("bun", ["--preload", plugin, entry, ...args], { cwd: dir, env: env({ WERK_USER_DIR: home }), encoding: "utf8" });
		return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
	};
	if (werk("init").code !== 0) throw new Error("werk init failed");
	for (const c of cards) {
		const args = ["add", c.id, "--title", c.title ?? `Title of ${c.id}`, ...(c.body ? ["--body", c.body] : []), ...(c.parent ? ["--parent", c.parent] : []), ...(c.kind ? ["--kind", c.kind] : [])];
		const a = werk(...args);
		if (a.code !== 0) throw new Error(`add ${c.id}: ${a.out}`);
		const b = werk("accept", c.id, "--actor", "you");
		if (b.code !== 0) throw new Error(`accept ${c.id}: ${b.out}`);
	}
	const proc: ChildProcess = spawn("bun", [entry, "serve", "--port", "0"], {
		cwd: dir,
		env: env({ WERK_USER_DIR: home, BUN_OPTIONS: `--preload ${plugin}`, WERK_OPEN: "true" }),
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
	for (let i = 0; i < 600 && !port; i++) {
		port = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? "";
		if (!port) await new Promise((r) => setTimeout(r, 50));
	}
	if (!port) throw new Error(`werk serve did not start: ${out}`);
	const name = dir.split("/").pop() as string;
	const url = `http://127.0.0.1:${port}`;
	return {
		dir,
		home,
		url,
		name,
		werk,
		cardUrl: (id) => `${url}/p/${encodeURIComponent(name)}/card/${encodeURIComponent(id)}`,
		stop() {
			const kids = spawnSync("pgrep", ["-P", String(proc.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
			proc.kill("SIGTERM");
			for (const k of kids) {
				try {
					process.kill(Number(k), "SIGTERM");
				} catch {}
			}
		},
	};
}

export { mkdirSync };
