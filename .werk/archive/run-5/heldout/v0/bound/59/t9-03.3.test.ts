import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { ROLE_ENV, SCRIPT_ENV, recordPath } from "../tests/fake-agent/agent";
import { writeScript } from "../tests/support/fake-script";
import { withProject } from "../tests/support/fixture";

const launch = (cwd: string, env: Record<string, string>) =>
	Bun.spawnSync(["claude", "--print"], { cwd, env, stdin: Buffer.from("{}\n"), stdout: "pipe", stderr: "pipe" });
const bare = () => {
	const env = { ...(process.env as Record<string, string>) };
	delete env[SCRIPT_ENV];
	delete env[ROLE_ENV];
	return env;
};

test("a launch with no script or no role fails and names what is missing", async () => {
	await withProject(({ dir }) => {
		const noScript = launch(dir, { ...bare(), [ROLE_ENV]: "builder" });
		expect(noScript.exitCode).not.toBe(0);
		expect(noScript.stderr.toString().toLowerCase()).toContain("script");

		const scriptPath = writeScript(dir, { roles: { builder: { replies: [[{ event: { type: "output", text: "x" } }]] } } });
		const noRole = launch(dir, { ...bare(), [SCRIPT_ENV]: scriptPath });
		expect(noRole.exitCode).not.toBe(0);
		expect(noRole.stderr.toString().toLowerCase()).toContain("role");
		expect(existsSync(recordPath(scriptPath))).toBe(false);
	});
});
