import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(process.cwd());

export type Card = { id: string; title: string; body?: string; parent?: string };

/** Seeds a scratch map log with cards and serves it with this checkout's own `werk serve`. */
export async function serveMap(cards: Card[]) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-y18-")));
	mkdirSync(join(dir, ".werk"));
	const ev = (e: object) => JSON.stringify(e);
	const lines = [
		ev({ type: "rooted", id: "what", title: "What we build", why: "w" }),
		ev({ type: "rooted", id: "how", title: "How we build it", why: "h" }),
		...cards.map((c) => ev({ type: "added", id: c.id, kind: "card", title: c.title, why: "", body: c.body ?? "", status: "open", parent: c.parent ?? "what" })),
	];
	const log = join(dir, ".werk/log.jsonl");
	writeFileSync(log, lines.join("\n") + "\n");
	const proc: ChildProcess = spawn("bun", [join(root, "src/cli/werk.ts"), "serve", "--port", "0"], {
		cwd: root,
		env: { ...process.env, WERK_LOG: log },
	});
	let out = "";
	proc.stdout?.on("data", (c) => { out += c; });
	proc.stderr?.on("data", (c) => { out += c; });
	const end = Date.now() + 15000;
	while (Date.now() < end && !/serves on/.test(out)) await new Promise((r) => setTimeout(r, 50));
	const m = out.match(/serves on (http:\/\/127\.0\.0\.1:\d+)/);
	if (!m) { proc.kill(); throw new Error("werk serve did not start: " + out); }
	const stop = () => { try { process.kill(proc.pid as number, "SIGKILL"); } catch {} try { execFileSync("pkill", ["-P", String(proc.pid)]); } catch {} };
	return { url: m[1], log, dir, stop };
}
