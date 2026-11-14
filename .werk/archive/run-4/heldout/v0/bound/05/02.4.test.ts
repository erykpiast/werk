import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { withProject } from "../tests/helpers/project.ts";

const CHECKOUT = resolve(import.meta.dir, "..");

test("02.4 a werk command adds a card; a failed test leaves no project folder", async () => {
  let kept = "";
  let failed: unknown;
  try {
    await withProject(async (dir) => {
      kept = dir;
      expect(readdirSync(dir)).toEqual([".git"]);
      // The werk command line must come from this checkout, not from the shell's path.
      const entry = ["bin/werk", "server/cli.ts", "server/werk.ts", "server/main.ts"].map((p) => join(CHECKOUT, p)).find(existsSync);
      if (!entry) throw new Error("the checkout has no werk command line");
      const run = Bun.spawnSync(entry.endsWith(".ts") ? ["bun", entry, "add", "card-one", "--title", "One"] : [entry, "add", "card-one", "--title", "One"], { cwd: dir });
      expect(run.exitCode).toBe(0);
      expect(readdirSync(dir)).not.toEqual([".git"]);
      throw new Error("deliberate failed check");
    });
  } catch (error) {
    failed = error;
  }
  expect(String(failed)).toContain("deliberate failed check");
  expect(existsSync(kept)).toBe(false);
  await withProject((dir) => {
    expect(readdirSync(dir)).toEqual([".git"]);
  });
});
