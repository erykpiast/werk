// Helpers of the browser tests: a project copy, its own `werk serve`, and cards made with the command line.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { cpSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";

// Playwright has no import.meta.dir, so this file keeps its own copies of the small helpers of lib.ts.
const root = process.cwd();
/** The command line of a project copy; `werk serve` reads the verbs plugin from the bunfig of its folder. */
const entryOf = (dir: string) => ["bun", join(dir, "src/cli/werk.ts")];
const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-v-")));
export type Proj = { dir: string; u: string };
function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined || k.startsWith("WERK_") || k.startsWith("GIT_") || k.startsWith("CLAUDE")) continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}
/** A copy of the base project ($WERK_BASE), with its own per-user folder. */
export function project(): Proj {
	const base = process.env.WERK_BASE;
	if (!base) throw new Error("WERK_BASE is not set");
	const dir = tmp();
	cpSync(base, dir, { recursive: true });
	for (const n of ["src", "scripts", "client", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version"]) cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	return { dir, u: tmp() };
}
export function werk(p: Proj, args: string[]) {
	const [cmd = "bun", ...rest] = entryOf(p.dir);
	const r = spawnSync(cmd, [...rest, ...args], { cwd: p.dir, env: cleanEnv({ WERK_USER_DIR: p.u }), encoding: "utf8" });
	return { code: r.status ?? -1, all: `${r.stdout}${r.stderr}` };
}

export type Served = { p: Proj; base: string; url: string; stop: () => void };

/** Starts this checkout's `werk serve` in a copy of the base project, on a free port. */
export async function serve(p: Proj = project(), port = 0): Promise<Served> {
	const proc: ChildProcess = spawn("bun", [join(p.dir, "src/cli/werk.ts"), "serve", "--port", String(port)], {
		cwd: p.dir,
		env: cleanEnv({ WERK_USER_DIR: p.u, WERK_OPEN: "true" }),
	});
	let out = "";
	proc.stdout?.on("data", (c) => {
		out += c;
	});
	proc.stderr?.on("data", (c) => {
		out += c;
	});
	const end = Date.now() + 20000;
	while (Date.now() < end && !/https?:\/\/127\.0\.0\.1:\d+/.test(out)) await new Promise((r) => setTimeout(r, 50));
	const m = out.match(/(http:\/\/127\.0\.0\.1:\d+)/);
	const stop = () => {
		try {
			spawnSync("pkill", ["-P", String(proc.pid)]);
		} catch {}
		try {
			process.kill(proc.pid as number, "SIGKILL");
		} catch {}
	};
	if (!m) {
		stop();
		throw new Error(`werk serve did not start: ${out}`);
	}
	const base = m[1] as string;
	return { p, base, url: `${base}/p/${encodeURIComponent(basename(p.dir))}/`, stop };
}

/** Adds a card with the command line; `accept` makes it real. */
export function card(p: Proj, id: string, title: string, body = "", opts: { ghost?: boolean; parent?: string } = {}) {
	const r = werk(p, ["add", id, "--title", title, "--why", "because", "--body", body, "--parent", opts.parent ?? "what"]);
	if (r.code !== 0) throw new Error(`add ${id}: ${r.all}`);
	if (!opts.ghost) {
		const a = werk(p, ["accept", id, "--actor", "you"]);
		if (a.code !== 0) throw new Error(`accept ${id}: ${a.all}`);
	}
}

/** The person opens the project, then a card by its title on the map. */
export async function openCard(page: Page, url: string, title: string) {
	await page.goto(url);
	await page.getByText(title).first().click({ timeout: 5000 });
}
