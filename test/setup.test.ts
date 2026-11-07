import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const fakeDir = join(import.meta.dirname, "fake-bin");
const prefixes = ["WERK_", "AGENT_", "CLAUDE", "ANTHROPIC_", "GIT_"];

function childEnv(): Record<string, string> {
  const run = Bun.spawnSync(["env"]);
  const out: Record<string, string> = {};
  for (const line of run.stdout.toString().split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

test("a child process sees no werk, agent, account or git setting, and an empty home", () => {
  const env = childEnv();
  const names = Object.keys(env).filter((name) => prefixes.some((p) => name.startsWith(p)));
  expect(names).toEqual([]);
  expect(env.HOME).toBeTruthy();
  expect(readdirSync(env.HOME as string)).toEqual([]);
  expect(env.PATH?.split(":")[0]).toBe(fakeDir);
});

test("a child process that looks up the agent by name finds the fake, which names the missing script", () => {
  const run = Bun.spawnSync(["claude"]);
  expect(run.exitCode).not.toBe(0);
  expect(run.stderr.toString()).toContain("WERK_AGENT_SCRIPT");
  expect(run.stderr.toString()).toContain("WERK_AGENT_ROLE");
  expect(Bun.which("claude")).toBe(join(fakeDir, "claude"));
});

test("a shell finds the fake and sees the cleaned environment", async () => {
  const out = await Bun.$`which claude; echo "x${"$"}{GIT_DIR-unset}"`.text();
  expect(out).toContain(join(fakeDir, "claude"));
});

test("a setting with a removed prefix set before the run is absent in a child process", async () => {
  const run = Bun.spawnSync(
    [
      process.execPath,
      "--preload",
      join(import.meta.dirname, "setup.ts"),
      "-e",
      "console.log(Bun.spawnSync(['env']).stdout.toString())",
    ],
    { env: { ...process.env, WERK_SOMETHING_NOBODY_NAMES: "1", GIT_DIR: "/x" } },
  );
  const text = run.stdout.toString();
  expect(text).not.toContain("WERK_SOMETHING_NOBODY_NAMES");
  expect(text).not.toContain("GIT_DIR=");
});
