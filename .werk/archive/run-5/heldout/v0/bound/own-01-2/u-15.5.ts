import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { appCopy, check, cleanEnv, copyBase, finish, join, tmp } from "./u-lib.ts";

type Entry = { name: string; path: string; dev: boolean };
const app = appCopy(false); // the werk checkout: its source runs in dev mode
const alpha = copyBase(tmp(), "alpha");
const home = tmp("werk-uhome-");
const file = join(home, "projects.json");
const stored = `${JSON.stringify([alpha], null, 2)}\n`;
writeFileSync(file, stored);

async function start(cwd: string, env: Record<string, string>) {
	const proc: ChildProcess = spawn("bun", [app.entry, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: home, WERK_OPEN: "true", BUN_OPTIONS: `--preload ${app.plugin}`, ...env }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => {
		out += c;
	});
	proc.stderr?.on("data", (c) => {
		out += c;
	});
	for (let i = 0; i < 600 && !/serves on http/.test(out); i++) await new Promise((r) => setTimeout(r, 50));
	const port = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1];
	if (!port) {
		console.error(`FAIL: werk serve did not start: ${out}`);
		process.exit(1);
	}
	const stop = async () => {
		const kids = spawnSync("pgrep", ["-P", String(proc.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
		const gone = new Promise<void>((r) => proc.once("exit", () => r()));
		proc.kill("SIGTERM");
		await Promise.race([gone, new Promise((r) => setTimeout(r, 4000))]);
		for (const k of kids)
			try {
				process.kill(Number(k), "SIGKILL");
			} catch {}
		await new Promise((r) => setTimeout(r, 300));
	};
	return { url: `http://127.0.0.1:${port}`, stop };
}
const list = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as Entry[];

let s = await start(app.dir, { WERK_DEV: "1" });
try {
	let l = await list(s.url);
	check(l[0]?.path === app.dir && l[0]?.name === basename(app.dir) && l[0]?.dev === true, `the werk checkout is first with its plain folder name: ${JSON.stringify(l)}`);
	check(l[1]?.path === alpha, `alpha is second: ${JSON.stringify(l)}`);
	check(readFileSync(file, "utf8") === stored, `the stored list still holds only alpha: ${readFileSync(file, "utf8")}`);
	// The removal operation belongs to the project switcher: the person asks the server to remove the project.
	const page = await (await fetch(s.url)).text();
	const token = page.match(/<meta name="werk-token" content="([^"]+)"/)?.[1] ?? "";
	const rm = await fetch(`${s.url}/projects/${encodeURIComponent(basename(app.dir))}`, { method: "DELETE", headers: { "x-werk-token": token } });
	check(rm.status >= 400 && rm.status < 500 && rm.status !== 404 && rm.status !== 405, `removing the werk checkout is refused by a removal operation: HTTP ${rm.status}`);
	l = await list(s.url);
	check(l[0]?.path === app.dir, "the werk checkout stays first");
	await s.stop();
	s = await start(alpha, {});
	l = await list(s.url);
	check(!l.some((e) => e.path === app.dir), `outside dev mode the werk checkout is not on the list: ${JSON.stringify(l.map((e) => e.path))}`);
} finally {
	await s.stop();
}
finish();
