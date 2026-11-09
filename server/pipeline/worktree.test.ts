// The start of a ticket's worktree. See #build-ticket and #build-conflict.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorktree, removeWorktree } from "./worktree";

let target: string;
const git = (...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd: target,
  });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString().trim();
};
const commit = (name: string) => {
  writeFileSync(join(target, name), name);
  git("add", "-A");
  git("commit", "--quiet", "-m", name);
};

beforeEach(() => {
  target = realpathSync(mkdtempSync(join(tmpdir(), "werk-wt-test-")));
  git("init", "--quiet", "-b", "main");
  commit("base");
  git("checkout", "--quiet", "-b", "werk-ticket/s/1");
  commit("own");
  git("checkout", "--quiet", "main");
  commit("tip");
});
afterEach(() => rmSync(target, { recursive: true, force: true }));

test("a branch that lacks the tip starts again from the tip, unless the build follows a conflict", async () => {
  const own = git("rev-parse", "werk-ticket/s/1");
  const fresh = await openWorktree(target, "s/1");
  if (!fresh.ok) throw new Error(fresh.reason);
  expect(
    Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: fresh.worktree.path })
      .stdout.toString()
      .trim(),
  ).toBe(git("rev-parse", "main"));
  await removeWorktree(fresh.worktree);
  git("branch", "-f", "werk-ticket/s/1", own);

  const kept = await openWorktree(target, "s/1", true);
  if (!kept.ok) throw new Error(kept.reason);
  expect(
    Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: kept.worktree.path })
      .stdout.toString()
      .trim(),
  ).toBe(own);
  await removeWorktree(kept.worktree);
});
