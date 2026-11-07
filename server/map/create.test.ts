import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMap } from "./create";

describe("createMap", () => {
  test("titles the top cards after the folder and ignores local files in git", async () => {
    const parent = mkdtempSync(join(tmpdir(), "werk-create-"));
    try {
      const dir = join(parent, "My App.v2");
      mkdirSync(dir);
      Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
      const store = await createMap(dir);
      writeFileSync(join(dir, ".werk", "chat.jsonl"), "x");
      writeFileSync(join(dir, ".werk", "lock"), "1");
      const log = await Bun.file(join(dir, ".werk", "log.jsonl")).text();
      expect(log).toContain("What My App.v2 does");
      expect(log).toContain("How My App.v2 is built");
      expect(store.dir).toBe(join(dir, ".werk"));
      const status = Bun.spawnSync(["git", "status", "--porcelain", "-uall"], { cwd: dir });
      expect(status.stdout.toString().trim().split("\n").sort()).toEqual([
        "?? .werk/.gitignore",
        "?? .werk/log.jsonl",
      ]);
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
