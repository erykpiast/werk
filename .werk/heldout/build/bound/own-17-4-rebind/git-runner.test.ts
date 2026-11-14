import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type GitExec,
  readMainLine,
  runGit,
  runWorktreeChange,
  spawnGit,
} from "../server/pipeline/git";

const base = process.env.WERK_BASE as string;

function copyBase(): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-git-"));
  cpSync(base, dir, { recursive: true });
  return dir;
}
const git = (cwd: string, ...a: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd });
const fast = { retries: 4, pauseMs: 1 };

describe("01.1 a lock held for the first try only", () => {
  test("the command succeeds on the second try", async () => {
    const dir = copyBase();
    try {
      const lock = join(dir, ".git", "index.lock");
      writeFileSync(join(dir, "f.txt"), "x");
      writeFileSync(lock, "");
      let n = 0;
      const exec: GitExec = async (args, cwd) => {
        n += 1;
        const run = await spawnGit(args, cwd);
        if (n === 1) rmSync(lock, { force: true }); // the other process lets go
        return run;
      };
      const result = await runGit(["add", "f.txt"], {
        cwd: dir,
        exec,
        settings: fast,
      });
      expect(n).toBe(2);
      expect(result).toMatchObject({ ok: true, tries: 2 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("01.2 no free processes", () => {
  test("four retries, then a git failure", async () => {
    const saved = { r: process.env.WERK_GIT_RETRIES, p: process.env.WERK_GIT_PAUSE_MS };
    delete process.env.WERK_GIT_RETRIES;
    process.env.WERK_GIT_PAUSE_MS = "1";
    try {
      let n = 0;
      const exec: GitExec = async () => {
        n += 1;
        return { code: -1, stdout: "", stderr: "spawn EAGAIN", startError: "EAGAIN" };
      };
      const result = await runGit(["status"], { cwd: ".", exec });
      expect(n).toBe(5);
      expect(result).toMatchObject({ ok: false, reason: "git-failure", tries: 5 });
      expect(JSON.stringify(result)).not.toMatch(/missing|no such branch/i);
    } finally {
      if (saved.r !== undefined) process.env.WERK_GIT_RETRIES = saved.r;
      if (saved.p === undefined) delete process.env.WERK_GIT_PAUSE_MS;
      else process.env.WERK_GIT_PAUSE_MS = saved.p;
    }
  });
});

describe("01.3 main line read under a lock on every try", () => {
  test("a git failure, not a missing branch", async () => {
    const dir = copyBase();
    try {
      const lock = join(dir, ".git", "index.lock");
      writeFileSync(lock, "");
      const locked = git(dir, "add", "-A");
      const stderr = locked.stderr.toString();
      expect(stderr).toMatch(/index\.lock/);
      let n = 0;
      const exec: GitExec = async () => {
        n += 1;
        return { code: 128, stdout: "", stderr };
      };
      const result = await readMainLine({ cwd: dir, exec, settings: fast });
      expect(n).toBe(5);
      expect(result.kind).toBe("git-failure");
      expect(result.kind).not.toBe("missing-branch");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("01.4 only branch is trunk", () => {
  test("a missing branch, not a git failure, after one read", async () => {
    const dir = copyBase();
    try {
      git(dir, "branch", "-m", "main", "trunk");
      let n = 0;
      const exec: GitExec = (args, cwd) => {
        n += 1;
        return spawnGit(args, cwd);
      };
      const result = await readMainLine({ cwd: dir, exec, settings: fast });
      expect(result).toEqual({ kind: "missing-branch" });
      expect(n).toBe(2); // one read each for main and master, no repeat
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("01.5 worktrees at the same time", () => {
  test("one finishes before the other starts, both exist, a plain error is not retried", async () => {
    const dir = copyBase();
    const wa = `${dir}-a`;
    const wb = `${dir}-b`;
    try {
      const events: string[] = [];
      const exec: GitExec = async (args, cwd) => {
        const tag = args[args.length - 1] === wa ? "a" : "b";
        events.push(`start ${tag}`);
        const run = await spawnGit(args, cwd);
        events.push(`end ${tag}`);
        return run;
      };
      const [a, b] = await Promise.all([
        runWorktreeChange(["worktree", "add", "-b", "ta", wa], { cwd: dir, exec, settings: fast }),
        runWorktreeChange(["worktree", "add", "-b", "tb", wb], { cwd: dir, exec, settings: fast }),
      ]);
      expect(a.ok && b.ok).toBe(true);
      expect(events).toEqual(["start a", "end a", "start b", "end b"]);
      const list = git(dir, "worktree", "list").stdout.toString();
      expect(list).toContain(wa.replace(/^\/private/, ""));
      expect(list).toContain(wb.replace(/^\/private/, ""));

      let n = 0;
      const counting: GitExec = (args, cwd) => {
        n += 1;
        return spawnGit(args, cwd);
      };
      const bad = await runGit(["checkout", "no-such-branch-here"], {
        cwd: dir,
        exec: counting,
        settings: fast,
      });
      expect(bad).toMatchObject({ ok: false, reason: "failed", tries: 1 });
      expect(n).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(wa, { recursive: true, force: true });
      rmSync(wb, { recursive: true, force: true });
    }
  });
});
