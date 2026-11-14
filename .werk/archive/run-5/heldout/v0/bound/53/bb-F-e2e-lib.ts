// Group F browser helpers. Playwright runs under node, so this file uses node APIs only.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(process.cwd());
const entry = join(root, "src/cli/werk.ts");
const plugin = join(root, "scripts/verbs-plugin.ts");

export type Cards = { id: string; title: string; body?: string; ghost?: boolean; parent?: string }[];

const mk = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

function cleanEnv(extra: Record<string, string>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env))
		if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_") && k !== "BUN_OPTIONS") env[k] = v;
	return { ...env, ...extra };
}

export const ev = (e: object) => JSON.stringify(e);

/** Copies $WERK_BASE into a fresh folder named `name` and writes a seeded map into it. */
export function makeProject(parent: string, name: string, cards: Cards, extra: object[] = []): string {
	const base = process.env.WERK_BASE;
	if (!base) throw new Error("WERK_BASE is not set");
	const dir = join(parent, name);
	cpSync(base, dir, { recursive: true });
	mkdirSync(join(dir, ".werk"), { recursive: true });
	const lines = [
		ev({ type: "rooted", id: "what", title: "What we build", why: "w" }),
		ev({ type: "rooted", id: "how", title: "How we build it", why: "h" }),
		...cards.flatMap((c) => [
			ev({ type: "added", id: c.id, kind: "card", title: c.title, why: "", body: c.body ?? "", status: "open", parent: c.parent ?? "what" }),
			...(c.ghost ? [] : [ev({ type: "accepted", id: c.id })]),
		]),
		...extra.map(ev),
	];
	writeFileSync(join(dir, ".werk/log.jsonl"), `${lines.join("\n")}\n`);
	return realpathSync(dir);
}

export function run(cwd: string, env: Record<string, string>, args: string[]): { code: number; out: string } {
	try {
		const out = execFileSync("bun", ["--preload", plugin, entry, ...args], { cwd, env: cleanEnv(env), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000 });
		return { code: 0, out };
	} catch (e) {
		const x = e as { status: number | null; stdout: string; stderr: string };
		return { code: x.status ?? -1, out: `${x.stdout}${x.stderr}` };
	}
}

export type Server = { port: number; url: string; stop(): void; wait(): Promise<void>; output(): string; proc: ChildProcess };

/** Starts `werk serve --port 0` as a child of the test. */
export async function startServe(cwd: string, home: string, port = 0): Promise<Server> {
	const proc = spawn("bun", [entry, "serve", "--port", String(port)], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: home, WERK_OPEN: "true", BUN_OPTIONS: `--preload ${plugin}` }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => { out += c; });
	proc.stderr?.on("data", (c) => { out += c; });
	const end = Date.now() + 30000;
	let m: RegExpMatchArray | null = null;
	while (Date.now() < end && !(m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)) && proc.exitCode === null)
		await new Promise((r) => setTimeout(r, 50));
	const kill = () => {
		try { execFileSync("pkill", ["-P", String(proc.pid)]); } catch {}
		try { process.kill(proc.pid as number, "SIGKILL"); } catch {}
	};
	if (!m) { kill(); throw new Error(`werk serve did not start: ${out}`); }
	const p = Number(m[1]);
	return {
		port: p,
		url: `http://127.0.0.1:${p}`,
		proc,
		output: () => out,
		stop: kill,
		wait: () => new Promise((r) => { const t = setTimeout(r, 4000); proc.once("exit", () => { clearTimeout(t); r(); }); }),
	};
}

/** A server over several seeded projects; the first is the folder of the first start. */
export async function serveProjects(projects: { name: string; cards: Cards; extra?: object[]; setup?: (werk: (...args: string[]) => { code: number; out: string }) => void }[]) {
	const parent = mk("bbF-e2e-");
	const home = mk("bbF-e2e-home-");
	const dirs: Record<string, string> = {};
	for (const p of projects) dirs[p.name] = makeProject(parent, p.name, p.cards, p.extra);
	for (const p of projects)
		p.setup?.((...args) => run(dirs[p.name] as string, { WERK_USER_DIR: home }, args));
	const s = await startServe(dirs[projects[0]?.name as string] as string, home);
	for (const p of projects.slice(1)) {
		const r = await fetch(`${s.url}/`);
		const token = (await r.text()).match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
		await fetch(`${s.url}/projects`, { method: "POST", headers: { "x-werk-token": token, "content-type": "application/json" }, body: JSON.stringify({ path: dirs[p.name] }) });
	}
	return {
		s,
		home,
		dirs,
		base: (name: string) => `${s.url}/p/${encodeURIComponent(name)}/`,
		werk: (name: string, ...args: string[]) => run(dirs[name] as string, { WERK_USER_DIR: home }, args),
		append: (name: string, ...events: object[]) => { for (const e of events) appendFileSync(join(dirs[name] as string, ".werk/log.jsonl"), `${ev(e)}\n`); },
	};
}

import type { Page } from "@playwright/test";
/** The person opens the project, then a card by its title on the map. */
export async function openCard(page: Page, base: string, title: string) {
	await page.goto(base);
	await page.getByText(title, { exact: true }).first().click({ timeout: 5000 });
}
