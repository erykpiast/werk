import { expect, test } from "bun:test";
import { join } from "node:path";

test("the browser test server refuses to start when the fake agent is not first on PATH", () => {
  const fakeDir = join(import.meta.dirname, "..", "test", "fake-bin");
  const path = (process.env.PATH ?? "").split(":").filter((dir) => dir !== fakeDir);
  const run = Bun.spawnSync([process.execPath, join(import.meta.dirname, "e2e-server.ts")], {
    env: { ...process.env, PATH: [...path, fakeDir].join(":") },
  });
  expect(run.exitCode).toBe(1);
  expect(run.stderr.toString()).toContain("not first on the program search list");
});
