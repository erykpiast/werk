import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { Page } from "@playwright/test";

const root = resolve(process.cwd());

export type Card = { id: string; title: string; body?: string; ghost?: boolean };

function cleanEnv(extra: Record<string, string>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_")) env[k] = v;
	return { ...env, ...extra };
}

/** Serves a copy of this checkout, with a seeded map, as the one project of a fresh server. */
export async function serveMap(cards: Card[]) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-q18-")));
	const u = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-q18u-")));
	for (const n of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "client"]) cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env: cleanEnv({}) });
	mkdirSync(join(dir, ".werk"));
	const ev = (e: object) => JSON.stringify(e);
	const lines = [
		ev({ type: "rooted", id: "what", title: "What we build", why: "w" }),
		ev({ type: "rooted", id: "how", title: "How we build it", why: "h" }),
		...cards.flatMap((c) => [
			ev({ type: "added", id: c.id, kind: "card", title: c.title, why: "", body: c.body ?? "", status: "open", parent: "what" }),
			...(c.ghost ? [] : [ev({ type: "accepted", id: c.id })]),
		]),
	];
	writeFileSync(join(dir, ".werk/log.jsonl"), lines.join("\n") + "\n");
	const env = cleanEnv({ WERK_USER_DIR: u });
	const proc: ChildProcess = spawn("bun", [join(dir, "src/cli/werk.ts"), "serve", "--port", "0"], { cwd: dir, env });
	let out = "";
	proc.stdout?.on("data", (c) => { out += c; });
	proc.stderr?.on("data", (c) => { out += c; });
	const end = Date.now() + 20000;
	while (Date.now() < end && !/serves on/.test(out)) await new Promise((r) => setTimeout(r, 50));
	const m = out.match(/serves on (http:\/\/127\.0\.0\.1:\d+)/);
	const stop = () => {
		try { execFileSync("pkill", ["-P", String(proc.pid)]); } catch {}
		try { process.kill(proc.pid as number, "SIGKILL"); } catch {}
	};
	if (!m) { stop(); throw new Error("werk serve did not start: " + out); }
	const werk = (args: string[]) => {
		try { return { code: 0, out: execFileSync("bun", [join(dir, "src/cli/werk.ts"), ...args], { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
		catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { code: x.status, out: `${x.stdout}${x.stderr}` }; }
	};
	return { url: `${m[1]}/p/${encodeURIComponent(basename(dir))}/`, dir, stop, werk };
}

/** The person opens the project, then a card by its title on the map. */
export async function openCard(page: Page, url: string, title: string) {
	await page.goto(url);
	await page.getByText(title).first().click({ timeout: 5000 });
}
