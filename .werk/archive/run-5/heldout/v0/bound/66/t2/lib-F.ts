// Node-only helpers for group F browser tests.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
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

export class Proj {
	dir: string;
	name: string;
	constructor(public home: string, name = "proj") {
		const base = process.env.WERK_BASE ?? process.env.HELDOUT_BASE;
		if (!base) throw new Error("WERK_BASE is not set");
		const parent = realpathSync(mkdtempSync(join(tmpdir(), "werk-t2f-")));
		this.dir = join(parent, name);
		cpSync(base, this.dir, { recursive: true });
		this.name = basename(this.dir);
	}
	werk(...args: string[]): { code: number; out: string } {
		const r = spawnSync("bun", ["--preload", plugin, entry, ...args], { cwd: this.dir, env: env({ WERK_USER_DIR: this.home }), encoding: "utf8" });
		return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
	}
	must(...args: string[]): void {
		const r = this.werk(...args);
		if (r.code !== 0) throw new Error(`werk ${args.join(" ")}: ${r.out}`);
	}
	card(c: Card): void {
		this.must("add", c.id, "--title", c.title ?? `Title of ${c.id}`, ...(c.body ? ["--body", c.body] : []), ...(c.parent ? ["--parent", c.parent] : []));
		if (!c.ghost) this.must("accept", c.id, "--actor", "you");
	}
	cardUrl(base: string, id: string): string {
		return `${base}/p/${encodeURIComponent(this.name)}/card/${encodeURIComponent(id)}`;
	}
	mapUrl(base: string): string {
		return `${base}/p/${encodeURIComponent(this.name)}/`;
	}
}

export function newHome(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-t2f-home-")));
}

export type Server = { proc: ChildProcess; url: string; stop(): Promise<void> };

function killTree(proc: ChildProcess): Promise<void> {
	return new Promise((res) => {
		if (proc.pid === undefined) return res();
		const kids = spawnSync("pgrep", ["-P", String(proc.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
		proc.once("exit", () => res());
		proc.kill("SIGTERM");
		for (const k of kids) {
			try {
				process.kill(Number(k), "SIGTERM");
			} catch {}
		}
		setTimeout(() => {
			for (const k of kids) {
				try {
					process.kill(Number(k), "SIGKILL");
				} catch {}
			}
			try {
				proc.kill("SIGKILL");
			} catch {}
			res();
		}, 4000);
	});
}

/** Starts `werk serve --port 0` in the project folder. */
export async function serve(p: Proj, port0 = "0"): Promise<Server> {
	const proc = spawn("bun", [entry, "serve", "--port", port0], {
		cwd: p.dir,
		env: env({ WERK_USER_DIR: p.home, BUN_OPTIONS: `--preload ${plugin}`, WERK_OPEN: "true" }),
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
	if (!port) {
		await killTree(proc);
		throw new Error(`werk serve did not start: ${out}`);
	}
	return { proc, url: `http://127.0.0.1:${port}`, stop: () => killTree(proc) };
}

/** Adds a second project to the running server of the same WERK_USER_DIR (a second `werk serve`). */
export function addToServer(p: Proj): { code: number; out: string } {
	const r = spawnSync("bun", [entry, "serve", "--port", "0"], {
		cwd: p.dir,
		env: env({ WERK_USER_DIR: p.home, BUN_OPTIONS: `--preload ${plugin}`, WERK_OPEN: "true" }),
		encoding: "utf8",
		timeout: 30000,
	});
	return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}
