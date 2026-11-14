import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(process.cwd());

/** A scratch map with cards, opened through this checkout's own `werk serve`. Throws when the verb is missing. */
export async function openMap(cards: { id: string; title: string; body: string; parent?: string }[]) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-y18-")));
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
	const env = { PATH: process.env.PATH, HOME: process.env.HOME, WERK_LOG: join(dir, ".werk", "log.jsonl") };
	const werk = (...args: string[]) => execFileSync("bun", ["src/cli/werk.ts", ...args], { cwd: root, env, encoding: "utf8" });
	werk("init");
	for (const c of cards) {
		const args = ["add", c.id, "--title", c.title, "--body", c.body];
		if (c.parent) args.push("--parent", c.parent);
		werk(...args);
	}
	const proc = spawn("bun", ["src/cli/werk.ts", "serve"], { cwd: root, env });
	let log = "";
	proc.stdout.on("data", (c) => { log += c; });
	proc.stderr.on("data", (c) => { log += c; });
	const exited = new Promise<number | null>((r) => proc.on("exit", r));
	const url = await Promise.race([
		new Promise<string>((r) => {
			const t = setInterval(() => {
				const m = /https?:\/\/\S+/.exec(log);
				if (m) { clearInterval(t); r(m[0]); }
			}, 100);
		}),
		exited.then((code) => { throw new Error(`werk serve exited ${code}: ${log}`); }),
	]);
	return { dir, proc, url, werk };
}
