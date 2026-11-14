import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchFake, writeScript } from "../tests/helpers/fake-launch.ts";
import { withProject } from "../tests/helpers/project.ts";

const MSG = `${JSON.stringify({ type: "user", message: { role: "user", content: "go" } })}\n`;

test("02.3 an edit outside the start folder fails the launch and changes nothing", async () => {
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "werk-outside-")));
  try {
    await withProject(async (dir) => {
      writeFileSync(join(outside, "keep.txt"), "same");
      symlinkSync(outside, join(dir, "link"));
      const escape = `../${dir.split("/").pop()}-escaped.txt`;
      const script = writeScript(dir, {
        roles: { builder: { replies: [[{ edit: { path: "ok.txt", content: "ok" } }, { edit: { path: escape, content: "bad" } }]] } },
      });
      const before = readdirSync(join(dir, ".."));
      const one = await launchFake({ cwd: dir, script, role: "builder", input: MSG });
      expect(one.exitCode).not.toBe(0);
      expect(existsSync(join(dir, "ok.txt"))).toBe(false);
      expect(readdirSync(join(dir, ".."))).toEqual(before);

      const script2 = writeScript(dir, {
        roles: { builder: { replies: [[{ edit: { path: "link/new.txt", content: "bad" } }]] } },
      });
      const two = await launchFake({ cwd: dir, script: script2, role: "builder", input: MSG });
      expect(two.exitCode).not.toBe(0);
      expect(readdirSync(outside)).toEqual(["keep.txt"]);
      expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("same");
    });
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});
