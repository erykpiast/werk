// Runs inside a test process started by 03.2.ts; does nothing otherwise.
import { expect, test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";

const out = process.env.HELDOUT_OUT;
test.skipIf(!out)("prints the child's settings", () => {
	const r = Bun.spawnSync(["sh", "-c", "env; echo HOME_IS=$HOME; echo FIRST=$(command -v claude)"], { stdout: "pipe" });
	const text = r.stdout.toString();
	const home = /HOME_IS=(.*)/.exec(text)?.[1] ?? "";
	writeFileSync(out as string, JSON.stringify({ text, home, entries: readdirSync(home), which: Bun.which("claude") }));
	expect(true).toBe(true);
});
