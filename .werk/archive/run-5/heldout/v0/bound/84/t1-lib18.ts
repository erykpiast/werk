// Browser-test helpers: a server over copies of the base project, one folder per project name.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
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

export type Card = { id: string; title?: string; body?: string; parent?: string; ghost?: boolean };
export type Site = {
	url: string;
	home: string;
	dirs: Record<string, string>;
	werk(project: string, ...args: string[]): { code: number; out: string };
	cardUrl(project: string, id: string): string;
	start(port?: number): Promise<void>;
	stop(): Promise<void>;
};

/** Copies of the base project, one per name, each with its cards, and this checkout's own `werk serve` over them. */
export async function site(projects: Record<string, Card[]>): Promise<Site> {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) throw new Error("WERK_BASE is not set to a base project");
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "werk-t1-site-")));
	const home = realpathSync(mkdtempSync(join(tmpdir(), "werk-t1-home-")));
	const dirs: Record<string, string> = {};
	for (const name of Object.keys(projects)) {
		const dir = join(parent, name);
		cpSync(base, dir, { recursive: true });
		dirs[name] = realpathSync(dir);
	}
	const names = Object.keys(projects);
	const werk = (project: string, ...args: string[]) => {
		const r = spawnSync("bun", ["--preload", plugin, entry, ...args], { cwd: dirs[project], env: env({ WERK_USER_DIR: home }), encoding: "utf8" });
		return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
	};
	for (const [name, cards] of Object.entries(projects)) {
		for (const c of cards) {
			const a = werk(name, "add", c.id, "--title", c.title ?? `Title of ${c.id}`, ...(c.body ? ["--body", c.body] : []), ...(c.parent ? ["--parent", c.parent] : []));
			if (a.code !== 0) throw new Error(`add ${c.id}: ${a.out}`);
			if (c.ghost) continue;
			const b = werk(name, "accept", c.id, "--actor", "you");
			if (b.code !== 0) throw new Error(`accept ${c.id}: ${b.out}`);
		}
	}
	// The stored list holds the other projects; the server starts in the first one.
	mkdirSync(home, { recursive: true });
	if (names.length > 1) writeFileSync(join(home, "projects.json"), JSON.stringify(names.slice(1).map((n) => dirs[n])));
	let proc: ChildProcess | undefined;
	const s: Site = {
		url: "",
		home,
		dirs,
		werk,
		cardUrl: (project, id) => `${s.url}/p/${project}/card/${encodeURIComponent(id)}`,
		async start(port0 = 0) {
			const p = spawn("bun", [entry, "serve", "--port", String(port0)], {
				cwd: dirs[names[0] as string],
				env: env({ WERK_USER_DIR: home, BUN_OPTIONS: `--preload ${plugin}`, WERK_OPEN: "true" }),
				stdio: ["ignore", "pipe", "pipe"],
			});
			proc = p;
			let out = "";
			p.stdout?.on("data", (c) => {
				out += c;
			});
			p.stderr?.on("data", (c) => {
				out += c;
			});
			let port = "";
			for (let i = 0; i < 600 && !port; i++) {
				port = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? "";
				if (!port) await new Promise((r) => setTimeout(r, 50));
			}
			if (!port) throw new Error(`werk serve did not start: ${out}`);
			s.url = `http://127.0.0.1:${port}`;
		},
		async stop() {
			if (!proc?.pid) return;
			const exited = new Promise<void>((r) => proc?.once("exit", () => r()));
			const kids = spawnSync("pgrep", ["-P", String(proc.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
			proc.kill("SIGTERM");
			for (const k of kids) {
				try {
					process.kill(Number(k), "SIGKILL");
				} catch {}
			}
			await Promise.race([exited, new Promise((r) => setTimeout(r, 4000))]);
		},
	};
	await s.start();
	return s;
}
