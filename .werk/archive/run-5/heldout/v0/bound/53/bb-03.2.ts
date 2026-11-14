// Run as: WERK_BB=1 CLAUDE_BB=1 GIT_BB=1 KEEP_ME=yes CI=true bun test .werk-heldout/bb-03.2.ts
import { expect, test } from "bun:test";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { FAKE_AGENT_BIN } from "../tests/support/env";

test("03.2 prefixed settings do not reach a child; unrelated stays; home is empty; fake first", () => {
	// The test run itself was started by a shell with the dirty settings (see the command).
	expect(process.env.KEEP_ME).toBe("yes");
	const run = Bun.spawnSync(
		["sh", "-c", 'env; echo "HOME_IS=$HOME"; echo "FIRST=$(command -v claude)"'],
		{ stdout: "pipe", stderr: "pipe" },
	);
	const out = run.stdout.toString();
	const names = out.split("\n").map((l) => l.split("=")[0] as string);
	for (const n of names) {
		expect(n.startsWith("WERK_")).toBe(false);
		expect(n.startsWith("CLAUDE")).toBe(false);
		expect(n.startsWith("ANTHROPIC_")).toBe(false);
		expect(n.startsWith("GIT_")).toBe(false);
	}
	expect(out).toContain("KEEP_ME=yes");
	const home = out.match(/^HOME_IS=(.*)$/m)?.[1] as string;
	expect(home).toBeTruthy();
	expect(home).not.toBe(process.env.REAL_HOME);
	expect(readdirSync(home)).toEqual([]);
	expect(out).toContain(`FIRST=${join(FAKE_AGENT_BIN, "claude")}`);
});
