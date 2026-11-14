import { expect, test } from "bun:test";
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHECKOUT } from "./bind2-lib.ts";

const run = (cwd: string, ...cmd: string[]) => {
  const r = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, CI: "true" } });
  return { code: r.exitCode, text: `${r.stdout}${r.stderr}` };
};

test("20.5 lint fails when the repository's subagent entry is a copy", () => {
  // A clean copy of the committed tree: the checkout's own folder stays as it is.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-b2-lint-")));
  try {
    expect(run(CHECKOUT, "sh", "-c", `git archive HEAD | tar -x -C '${dir}'`).code).toBe(0);
    expect(run(dir, "bun", "install", "--frozen-lockfile").code).toBe(0);
    const entry = join(dir, ".claude/agents/test-scope.md");
    // Given: the repository links its entry to the shipped definition, and make lint passes.
    expect(lstatSync(entry).isSymbolicLink()).toBe(true);
    const target = "../../server/agents/subagents/test-scope.md";
    const before = run(dir, "make", "lint");
    expect(before.code, before.text).toBe(0);
    // When: the developer replaces the link with a plain copy of the same file.
    const copy = readFileSync(join(dir, "server/agents/subagents/test-scope.md"), "utf8");
    unlinkSync(entry);
    writeFileSync(entry, copy);
    const failing = run(dir, "make", "lint");
    expect(failing.code).not.toBe(0);
    expect(failing.text).toMatch(/test-scope/);
    expect(failing.text).toMatch(/plain file/);
    // When: the developer restores the link.
    unlinkSync(entry);
    symlinkSync(target, entry);
    const after = run(dir, "make", "lint");
    expect(after.code, after.text).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 240000);
