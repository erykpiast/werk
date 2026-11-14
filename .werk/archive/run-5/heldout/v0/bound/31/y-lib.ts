import { appendFileSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "./lib.ts";

const failures: string[] = [];

/** Records a failed check and goes on, so one run names every failure. */
export function expectThat(ok: boolean, msg: string) {
	if (!ok) failures.push(msg);
}

export function finish() {
	if (failures.length > 0) {
		console.error("FAIL:\n- " + failures.join("\n- "));
		process.exit(1);
	}
}

/** A scratch map in a fresh folder; runs this checkout's own command line from the checkout root. */
export function project() {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-y-")));
	const log = join(dir, ".werk", "log.jsonl");
	const werk = (...args: string[]) => {
		const p = Bun.spawnSync(["bun", "src/cli/werk.ts", ...args], {
			cwd: root,
			env: { PATH: process.env.PATH, HOME: process.env.HOME, WERK_LOG: log },
			stdout: "pipe",
			stderr: "pipe",
			timeout: 60000,
		});
		return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString(), all: p.stdout.toString() + p.stderr.toString() };
	};
	const events = () => werk("events");
	const append = (line: string) => appendFileSync(log, line + "\n");
	const raw = () => readFileSync(log, "utf8");
	return { dir, log, werk, events, append, raw };
}

/** The number of events that `werk events` lists, or -1 when the verb fails. */
export function eventCount(p: ReturnType<typeof project>): number {
	const r = p.events();
	if (r.code !== 0) return -1;
	return r.out.split("\n").filter((l) => l.trim() !== "").length;
}
