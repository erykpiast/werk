import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { userInfo } from "node:os";

// The command sets WERK_HELD_A, CLAUDE_HELD_B, ANTHROPIC_HELD_C, GIT_HELD_D and HELD_UNRELATED in the shell.
test("03.2 settings of werk, the agent and git do not reach a child process", async () => {
	const proc = Bun.spawn(["sh", "-c", 'env; echo "HOMEIS=$HOME"'], { stdout: "pipe" });
	const out = await new Response(proc.stdout).text();
	await proc.exited;
	for (const name of ["WERK_HELD_A", "CLAUDE_HELD_B", "ANTHROPIC_HELD_C", "GIT_HELD_D"]) {
		expect(out).not.toContain(`${name}=`);
	}
	expect(out).toContain("HELD_UNRELATED=keep");
	const home = /^HOMEIS=(.*)$/m.exec(out)?.[1] ?? "";
	expect(home).not.toBe("");
	expect(home).not.toBe(userInfo().homedir);
	expect(home).not.toBe(process.env.HELDOUT_REAL_HOME ?? "\0");
	expect(readdirSync(home)).toEqual([]);
	const which = Bun.spawn(["sh", "-c", "command -v claude"], { stdout: "pipe" });
	const found = (await new Response(which.stdout).text()).trim();
	await which.exited;
	expect(found).toContain("testing/fake-agent");
	expect(Bun.which("claude")).toContain("testing/fake-agent");
});
