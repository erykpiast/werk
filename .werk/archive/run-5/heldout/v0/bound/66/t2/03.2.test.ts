// Run with: WERK_T2A=1 CLAUDE_T2A=1 GIT_T2A=1 T2A_UNRELATED=keep CI=true bun test <this file>
import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { userInfo } from "node:os";

test("prefixed settings do not reach a child; the unrelated one does", () => {
	const run = Bun.spawnSync(["sh", "-c", 'env; echo "HOMEIS=$HOME"; echo "FIRST=$(command -v claude)"'], { stdout: "pipe", stderr: "pipe" });
	const out = run.stdout.toString();
	const names = out.split("\n").map((l) => l.split("=")[0] ?? "");
	expect(names).not.toContain("WERK_T2A");
	expect(names).not.toContain("CLAUDE_T2A");
	expect(names).not.toContain("GIT_T2A");
	expect(out).toContain("T2A_UNRELATED=keep");
	const home = /^HOMEIS=(.*)$/m.exec(out)?.[1] as string;
	expect(home).not.toBe(userInfo().homedir);
	expect(readdirSync(home)).toEqual([]);
	const first = /^FIRST=(.*)$/m.exec(out)?.[1] as string;
	expect(first).toMatch(/tests\/fake-agent\/bin\/claude$/);
});
