import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { withProject } from "../tests/helpers/project.ts";
import { werk } from "./bind-lib.ts";

test("02.4 a werk command adds a card; a failed test leaves no project folder", async () => {
  let kept = "";
  let failed: unknown;
  try {
    await withProject(async (dir) => {
      kept = dir;
      expect(readdirSync(dir)).toEqual([".git"]);
      expect(existsSync(`${dir}/.git`)).toBe(true);
      // No map exists, so the add needs a map folder first; werk add itself must create the card.
      const run = await werk(dir, "add", "card-one", "--title", "One");
      expect(run.code).toBe(0);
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
