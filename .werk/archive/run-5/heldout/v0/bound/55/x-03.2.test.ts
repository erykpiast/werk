import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { userInfo } from "node:os";

// Run with: WERK_HELDOUT=1 CLAUDE_HELDOUT=1 GIT_HELDOUT=1 HELDOUT_UNRELATED=keep bun test <this file>
test("prefixed settings do not reach a child; the unrelated one does", () => {
	const run = Bun.spawnSync(["sh", "-c", 'env; echo "HOMEIS=$HOME"; echo "FIRST=$(command -v claude)"'], {
		stdout: "pipe",
	});
	const out = run.stdout.toString();
	const names = out.split("\n").map((l) => l.split("=")[0]);
	expect(names.filter((n) => /^(WERK_|CLAUDE|ANTHROPIC_|GIT_)/.test(n ?? ""))).toEqual([]);
	expect(out).toContain("HELDOUT_UNRELATED=keep");
	const home = /^HOMEIS=(.*)$/m.exec(out)?.[1] as string;
	expect(home).not.toBe(userInfo().homedir);
	expect(readdirSync(home)).toEqual([]);
	const first = /^FIRST=(.*)$/m.exec(out)?.[1] as string;
	expect(first).toMatch(/tests\/fake-agent\/bin\/claude$/);
});
