import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";

const root = resolve(process.cwd());
const plugin = join(root, "scripts/verbs-plugin.ts");

export type Card = { id: string; title: string; body?: string; parent?: string };

const run = (cwd: string, env: Record<string, string>, args: string[]) => {
	const r = spawnSync("bun", ["--preload", plugin, join(root, "src/cli/werk.ts"), ...args], { cwd, env: { ...process.env, ...env, WERK_DEV: "" }, encoding: "utf8" });
	return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};

/** A scratch git project whose map holds the given cards as open cards under what, served by this checkout's own `werk serve`. */
export async function serveMap(cards: Card[]) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-w18-")));
	const userDir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-w18u-")));
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
	mkdirSync(join(dir, ".werk"));
	const ev = (e: object) => JSON.stringify(e);
	const lines = [
		ev({ type: "rooted", id: "what", title: "What we build", why: "w" }),
		ev({ type: "rooted", id: "how", title: "How we build it", why: "h" }),
		...cards.map((c) => ev({ type: "added", id: c.id, kind: "card", title: c.title, why: "", body: c.body ?? "", status: "open", parent: c.parent ?? "what" })),
	];
	writeFileSync(join(dir, ".werk/log.jsonl"), lines.join("\n") + "\n");
	const env = { WERK_USER_DIR: userDir, WERK_OPEN: "true" };
	const proc: ChildProcess = spawn("bun", ["--preload", plugin, join(root, "src/cli/werk.ts"), "serve", "--port", "0"], {
		cwd: dir,
		env: { ...process.env, ...env, WERK_DEV: "", BUN_OPTIONS: `--preload ${plugin}` },
	});
	let out = "";
	proc.stdout?.on("data", (c) => { out += c; });
	proc.stderr?.on("data", (c) => { out += c; });
	const stop = () => {
		try { execFileSync("pkill", ["-9", "-P", String(proc.pid)]); } catch {}
		try { process.kill(proc.pid as number, "SIGKILL"); } catch {}
	};
	const end = Date.now() + 20000;
	while (Date.now() < end && !/serves on/.test(out)) await new Promise((r) => setTimeout(r, 50));
	const m = out.match(/serves on (http:\/\/127\.0\.0\.1:\d+)/);
	if (!m) { stop(); throw new Error("werk serve did not start: " + out); }
	const name = dir.split("/").at(-1) as string;
	return { url: `${m[1]}/p/${encodeURIComponent(name)}/`, dir, stop, werk: (args: string[]) => run(dir, env, args) };
}

/** The person opens the project and then a card by its title on the map. */
export async function openCard(page: Page, url: string, title: string) {
	await page.goto(url);
	await page.getByText(title).first().click({ timeout: 5000 });
}
