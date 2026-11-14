import { expect, test } from "bun:test";
import { launchFake, writeScript } from "../tests/helpers/fake-launch.ts";
import { withProject } from "../tests/helpers/project.ts";

test("02.2 a missing role or a missing script fails at once and names the value", async () => {
  await withProject(async (dir) => {
    const script = writeScript(dir, { roles: { builder: { replies: [[{ event: { a: 1 } }]] } } });
    const noRole = await launchFake({ cwd: dir, script });
    expect(noRole.exitCode).not.toBe(0);
    expect(noRole.stderr.toLowerCase()).toContain("role");
    expect(noRole.stderr).not.toContain("WERK_FAKE_SCRIPT is not set");
    const noScript = await launchFake({ cwd: dir, role: "builder" });
    expect(noScript.exitCode).not.toBe(0);
    expect(noScript.stderr.toLowerCase()).toContain("script");
    expect(noScript.stderr).not.toContain("WERK_AGENT_ROLE is not set");
  });
});
