import { expect, test } from "bun:test";
import { launchEnv, readRecord, writeScript } from "../tests/support/fake-script";
import { withProject } from "../tests/support/fixture";

test("each launch plays its next reply and the third fails", async () => {
	await withProject(({ dir }) => {
		const scriptPath = writeScript(dir, {
			roles: {
				grader: {
					replies: [[{ event: { type: "first" } }], [{ event: { type: "second" } }]],
				},
			},
		});
		const go = () =>
			Bun.spawnSync(["claude", "--print"], {
				cwd: dir,
				env: launchEnv(scriptPath, "grader"),
				stdin: Buffer.from('{"type":"user","message":{"role":"user","content":"go"}}\n'),
				stdout: "pipe",
				stderr: "pipe",
			});
		const one = go();
		expect(one.stdout.toString()).toContain("first");
		const two = go();
		expect(two.stdout.toString()).toContain("second");
		const three = go();
		expect(three.exitCode).not.toBe(0);
		expect(three.stderr.toString()).toMatch(/has 2 replies/);
		const launches = readRecord(scriptPath).filter((e) => e.kind === "launch" && e.role === "grader");
		expect(launches).toHaveLength(3);
	});
});
