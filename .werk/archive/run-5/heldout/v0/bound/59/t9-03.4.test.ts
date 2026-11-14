import { expect, test } from "bun:test";
import { launchEnv, readRecord, writeScript } from "../tests/support/fake-script";
import { withProject } from "../tests/support/fixture";

test("each launch plays the next reply; the third has none", async () => {
	await withProject(({ dir }) => {
		const scriptPath = writeScript(dir, {
			roles: { grader: { replies: [[{ event: { type: "output", text: "first" } }], [{ event: { type: "output", text: "second" } }]] } },
		});
		const go = () =>
			Bun.spawnSync(["claude", "--print"], { cwd: dir, env: launchEnv(scriptPath, "grader"), stdin: Buffer.from("{}\n"), stdout: "pipe", stderr: "pipe" });
		const a = go();
		expect(a.exitCode).toBe(0);
		expect(a.stdout.toString()).toContain("first");
		const b = go();
		expect(b.exitCode).toBe(0);
		expect(b.stdout.toString()).toContain("second");
		const c = go();
		expect(c.exitCode).not.toBe(0);
		expect(c.stderr.toString()).toMatch(/has 2 replies/);
		const launches = readRecord(scriptPath).filter((e) => e.kind === "launch" && e.role === "grader");
		expect(launches).toHaveLength(3);
	});
});
