import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launchFake, launchRecords, writeScript } from "../tests/helpers/fake-launch.ts";
import { withProject } from "../tests/helpers/project.ts";

const MSG = `${JSON.stringify({ type: "user", message: { role: "user", content: "go" } })}\n`;

test("02.1 the scripted fake answers by its real name, plays one reply per launch, then fails", async () => {
  await withProject(async (dir) => {
    expect(Bun.which("claude")).toContain("tests/fake-agent/bin");
    const script = writeScript(dir, {
      roles: {
        builder: {
          replies: [
            [{ edit: { path: "hello.txt", content: "hi" } }, { event: { type: "result", n: 1 } }],
            [{ event: { type: "result", n: 2 } }],
          ],
        },
      },
    });
    const one = await launchFake({ cwd: dir, script, role: "builder", input: MSG });
    expect(one.exitCode).toBe(0);
    expect(one.events.length).toBeGreaterThan(0);
    expect(existsSync(join(dir, "hello.txt"))).toBe(true);
    expect(readFileSync(join(dir, "hello.txt"), "utf8")).toBe("hi");
    expect(launchRecords(script).some((r) => r.kind === "launch" && r.role === "builder")).toBe(true);

    const two = await launchFake({ cwd: dir, script, role: "builder", input: MSG });
    expect(two.exitCode).toBe(0);
    expect(two.events).toContainEqual({ type: "result", n: 2 });

    const three = await launchFake({ cwd: dir, script, role: "builder", input: MSG });
    expect(three.exitCode).not.toBe(0);
    expect(three.stderr).toMatch(/role builder has 2 replies/);
  });
});
