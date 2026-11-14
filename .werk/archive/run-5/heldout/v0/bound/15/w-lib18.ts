// Playwright runs under Node, so this file uses Node APIs only.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";

const root = resolve(process.cwd());
const env = (extra: Record<string, string> = {}) => ({
	...process.env,
	BUN_OPTIONS: `--preload=${join(root, "scripts/verbs-plugin.ts")}`,
	...extra,
});

export const werk = (cwd: string, args: string[]) => execFileSync("bun", [join(root, "src/cli/werk.ts"), ...args], { cwd, env: env(), encoding: "utf8" });

export type Map18 = { dir: string; stop(): void; open(page: Page, id: string): Promise<void> };

/** A scratch project served by this checkout's own `werk serve`. Cards are [id, body]; the person accepts each one. */
export async function serveMap(cards: [string, string][], ghosts: [string, string][] = []): Promise<Map18> {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-w18-")));
	const dir = join(base, "proj");
	mkdirSync(dir);
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
	werk(dir, ["init"]);
	const addCard = (id: string, body: string) => werk(dir, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", body]);
	for (const [id, body] of cards) {
		addCard(id, body);
		werk(dir, ["accept", id, "--actor", "you"]);
	}
	for (const [id, body] of ghosts) addCard(id, body);
	let out = "";
	const proc: ChildProcess = spawn("bun", [join(root, "src/cli/werk.ts"), "serve", "--port", "0"], {
		cwd: dir,
		env: env({ WERK_USER_DIR: join(base, "user"), WERK_OPEN: "true" }),
	});
	proc.stdout?.on("data", (c) => { out += c; });
	proc.stderr?.on("data", (c) => { out += c; });
	const stop = () => {
		try { execFileSync("pkill", ["-P", String(proc.pid)]); } catch {}
		proc.kill("SIGKILL");
	};
	let port = 0;
	for (let i = 0; i < 400 && !port; i++) {
		const m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) port = Number(m[1]);
		else await new Promise((r) => setTimeout(r, 50));
	}
	if (!port) {
		stop();
		throw new Error("werk serve did not start: " + out);
	}
	const url = `http://127.0.0.1:${port}`;
	const list = (await (await fetch(`${url}/projects`)).json()) as { path: string; address: string }[];
	const entry = list.find((e) => e.path === dir);
	if (!entry) {
		stop();
		throw new Error("project not on the list: " + JSON.stringify(list));
	}
	return {
		dir,
		stop,
		open: async (page, id) => {
			await page.goto(`${url}${entry.address}`);
			await page.getByText(id, { exact: false }).first().click();
		},
	};
}
