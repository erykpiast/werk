import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type GitExec,
  type GitRun,
  readMainLine,
  runGit,
  runWorktreeChange,
  spawnGit,
} from "./git";

const fast = { retries: 4, pauseMs: 1 };
const LOCK: GitRun = {
  code: 128,
  stdout: "",
  stderr: "fatal: Unable to create '/r/.git/index.lock': File exists.",
};
const OK: GitRun = { code: 0, stdout: "done\n", stderr: "" };

function script(runs: GitRun[]): { exec: GitExec; calls: () => number } {
  let n = 0;
  return {
    exec: async () => runs[Math.min(n++, runs.length - 1)] as GitRun,
    calls: () => n,
  };
}

describe("runGit", () => {
  test("a lock error then success returns the success with two tries", async () => {
    const s = script([LOCK, OK]);
    const result = await runGit(["status"], { cwd: ".", exec: s.exec, settings: fast });
    expect(result).toEqual({ ok: true, stdout: "done\n", tries: 2 });
  });

  test("five resource errors return a git failure after four retries", async () => {
    const s = script([{ code: -1, stdout: "", stderr: "spawn failed", startError: "EAGAIN" }]);
    const result = await runGit(["status"], { cwd: ".", exec: s.exec, settings: fast });
    expect(result).toMatchObject({ ok: false, reason: "git-failure", tries: 5 });
    expect(s.calls()).toBe(5);
  });

  test("a failure that is neither a resource error nor a lock is not retried", async () => {
    const s = script([{ code: 128, stdout: "", stderr: "fatal: not a git repository" }]);
    const result = await runGit(["status"], { cwd: ".", exec: s.exec, settings: fast });
    expect(result).toMatchObject({ ok: false, reason: "failed", tries: 1 });
    expect(s.calls()).toBe(1);
  });

  test("reads its try count and pause from the settings with the project's prefix", async () => {
    const s = script([LOCK]);
    const saved = { ...process.env };
    process.env.WERK_GIT_RETRIES = "1";
    process.env.WERK_GIT_PAUSE_MS = "1";
    try {
      const result = await runGit(["status"], { cwd: ".", exec: s.exec });
      expect(result).toMatchObject({ ok: false, reason: "git-failure", tries: 2 });
    } finally {
      process.env.WERK_GIT_RETRIES = saved.WERK_GIT_RETRIES;
      process.env.WERK_GIT_PAUSE_MS = saved.WERK_GIT_PAUSE_MS;
      if (saved.WERK_GIT_RETRIES === undefined) delete process.env.WERK_GIT_RETRIES;
      if (saved.WERK_GIT_PAUSE_MS === undefined) delete process.env.WERK_GIT_PAUSE_MS;
    }
  });
});

describe("runWorktreeChange", () => {
  test("two changes started together run one after the other", async () => {
    const events: string[] = [];
    const exec: GitExec = async (args) => {
      events.push(`start ${args[0]}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
      events.push(`end ${args[0]}`);
      return OK;
    };
    const [a, b] = await Promise.all([
      runWorktreeChange(["a"], { cwd: ".", exec, settings: fast }),
      runWorktreeChange(["b"], { cwd: ".", exec, settings: fast }),
    ]);
    expect(a.ok && b.ok).toBe(true);
    expect(events).toEqual(["start a", "end a", "start b", "end b"]);
  });

  test("two real worktree additions both succeed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "werk-git-wt-"));
    try {
      const repo = join(dir, "repo");
      Bun.spawnSync(["git", "init", "--quiet", "-b", "main", repo]);
      const git = (...a: string[]) =>
        Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo });
      git("commit", "--allow-empty", "-q", "-m", "x");
      const [a, b] = await Promise.all([
        runWorktreeChange(["worktree", "add", "-b", "a", join(dir, "a")], {
          cwd: repo,
          settings: fast,
        }),
        runWorktreeChange(["worktree", "add", "-b", "b", join(dir, "b")], {
          cwd: repo,
          settings: fast,
        }),
      ]);
      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("readMainLine", () => {
  test("a lock error on every try is a git failure, not a missing branch", async () => {
    const s = script([LOCK]);
    const result = await readMainLine({ cwd: ".", exec: s.exec, settings: fast });
    expect(result).toMatchObject({ kind: "git-failure", tries: 5 });
  });

  describe("in a real repository", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "werk-git-main-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    test("a repository with no main or master branch is a missing branch", async () => {
      Bun.spawnSync(["git", "init", "--quiet", "-b", "trunk"], { cwd: dir });
      Bun.spawnSync(
        [
          "git",
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@t",
          "commit",
          "--allow-empty",
          "-q",
          "-m",
          "x",
        ],
        { cwd: dir },
      );
      expect(await readMainLine({ cwd: dir, settings: fast })).toEqual({ kind: "missing-branch" });
    });

    test("finds main, and master when main is absent", async () => {
      Bun.spawnSync(["git", "init", "--quiet", "-b", "master"], { cwd: dir });
      Bun.spawnSync(
        [
          "git",
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@t",
          "commit",
          "--allow-empty",
          "-q",
          "-m",
          "x",
        ],
        { cwd: dir },
      );
      const result = await readMainLine({ cwd: dir, settings: fast });
      expect(result).toMatchObject({ kind: "found", branch: "master" });
    });

    test("a folder that is not a repository is a git failure", async () => {
      expect(await readMainLine({ cwd: dir, settings: fast })).toMatchObject({
        kind: "git-failure",
      });
    });
  });
});

describe("spawnGit", () => {
  test("reports a process that cannot start with its error code", async () => {
    const result = await spawnGit(["status"], "/no/such/folder/for/werk");
    expect(result.code).not.toBe(0);
    expect(result.startError).toBeDefined();
  });
});
