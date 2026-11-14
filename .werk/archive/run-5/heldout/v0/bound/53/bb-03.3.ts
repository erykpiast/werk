import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { launchEnv, writeScript } from "../tests/support/fake-script";
import { projectScope } from "../tests/support/fixture";

const project = projectScope();

test("03.3 missing script or role fails and names what is missing", () => {
	const { dir } = project();
	const noScript = { ...launchEnv("x", "builder") } as Record<string, string | undefined>;
	delete noScript.WERK_FAKE_SCRIPT;
	const a = Bun.spawnSync(["claude"], { env: noScript, stderr: "pipe", stdout: "pipe" });
	expect(a.exitCode).not.toBe(0);
	expect(a.stderr.toString()).toContain("script");
	expect(a.stderr.toString()).toContain("WERK_FAKE_SCRIPT");

	const scriptPath = writeScript(dir, { roles: { builder: { replies: [[]] } } });
	const noRole = { ...launchEnv(scriptPath, "builder") } as Record<string, string | undefined>;
	delete noRole.WERK_AGENT_ROLE;
	const b = Bun.spawnSync(["claude"], { env: noRole, stderr: "pipe", stdout: "pipe" });
	expect(b.exitCode).not.toBe(0);
	expect(b.stderr.toString()).toContain("role");
	expect(b.stderr.toString()).toContain("WERK_AGENT_ROLE");
	// no launch is recorded as played
	expect(existsSync(`${scriptPath}.launches.jsonl`)).toBe(false);
});
