import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";

// The command sets WERK_T9, CLAUDE_T9, ANTHROPIC_T9, GIT_T9 and T9_UNRELATED in the person's shell, and T9_REAL_HOME.
test("prefixed settings do not reach a child; the unrelated one does; home is empty; the fake is first", () => {
	const r = Bun.spawnSync(["sh", "-c", 'env; echo "HOMEIS=$HOME"; echo "AGENT=$(command -v claude)"'], { stdout: "pipe", stderr: "pipe" });
	const out = r.stdout.toString();
	const names = out.split("\n").map((l) => l.split("=")[0]);
	for (const n of ["WERK_T9", "CLAUDE_T9", "ANTHROPIC_T9", "GIT_T9"]) expect(names).not.toContain(n);
	expect(out).toContain("T9_UNRELATED=keep");
	const home = out.match(/^HOMEIS=(.*)$/m)?.[1] ?? "";
	expect(home).not.toBe("");
	expect(home).not.toBe(process.env.T9_REAL_HOME ?? "unset");
	expect(readdirSync(home)).toEqual([]);
	const agent = out.match(/^AGENT=(.*)$/m)?.[1] ?? "";
	expect(dirname(agent)).toBe(join(import.meta.dir, "..", "tests", "fake-agent", "bin"));
	// The person's real settings were present when the run started.
	expect(process.env.T9_REAL_HOME).toBeTruthy();
});
