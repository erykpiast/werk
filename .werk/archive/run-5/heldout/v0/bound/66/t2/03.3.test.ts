import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { recordPath } from "../../tests/fake-agent/agent";
import { launchEnv, writeScript } from "../../tests/support/fake-script";
import { withProject } from "../../tests/support/fixture";

test("a launch with no script or no role fails and names what is missing", async () => {
	await withProject(({ dir }) => {
		const noScript: Record<string, string | undefined> = { ...launchEnv("x", "builder") };
		delete noScript.WERK_FAKE_SCRIPT;
		const a = Bun.spawnSync(["claude"], { env: noScript, stdout: "pipe", stderr: "pipe", stdin: Buffer.from("") });
		expect(a.exitCode).not.toBe(0);
		expect(a.stderr.toString()).toContain("WERK_FAKE_SCRIPT");

		const scriptPath = writeScript(dir, { roles: { builder: { replies: [[]] } } });
		const noRole: Record<string, string | undefined> = { ...launchEnv(scriptPath, "builder") };
		delete noRole.WERK_AGENT_ROLE;
		const b = Bun.spawnSync(["claude"], { env: noRole, stdout: "pipe", stderr: "pipe", stdin: Buffer.from("") });
		expect(b.exitCode).not.toBe(0);
		expect(b.stderr.toString()).toContain("WERK_AGENT_ROLE");
		expect(existsSync(recordPath(scriptPath))).toBe(false);
	});
});
