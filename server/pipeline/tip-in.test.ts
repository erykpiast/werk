import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeTip } from "./tip-in";
import { commitPass, openWorktree, removeWorktree, type Worktree } from "./worktree";

const ID = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];

function git(cwd: string, ...args: string[]): string {
  const run = Bun.spawnSync(["git", ...ID, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
  return run.stdout.toString();
}

let target: string;
let worktree: Worktree | undefined;

beforeEach(() => {
  target = mkdtempSync(join(tmpdir(), "werk-tipin-"));
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "list.txt"), "a\nb\n");
  writeFileSync(join(target, "code.txt"), "one\ntwo\n");
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
});

afterEach(async () => {
  if (worktree) await removeWorktree(worktree);
  worktree = undefined;
  rmSync(target, { recursive: true, force: true });
});

async function open(): Promise<Worktree> {
  const opened = await openWorktree(target, "t1");
  if (!opened.ok) throw new Error(opened.reason);
  worktree = opened.worktree;
  return opened.worktree;
}

const mainCommit = (file: string, text: string) => {
  writeFileSync(join(target, file), text);
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", `main ${file}`);
};

describe("mergeTip", () => {
  test("a main line that has not moved merges nothing", async () => {
    const wt = await open();
    await commitPass(wt, "t1", 1);
    expect(await mergeTip(wt)).toEqual({ kind: "unmoved" });
  });

  test("a main line that gained a commit is in the branch after the merge", async () => {
    const wt = await open();
    writeFileSync(join(wt.path, "code.txt"), "one\ntwo\nthree\n");
    await commitPass(wt, "t1", 1);
    mainCommit("other.txt", "x\n");
    const result = await mergeTip(wt);
    expect(result.kind).toBe("merged");
    expect(readFileSync(join(wt.path, "other.txt"), "utf8")).toBe("x\n");
  });

  test("two lines added to the end of one list are both kept", async () => {
    const wt = await open();
    writeFileSync(join(wt.path, "list.txt"), "a\nb\nours\n");
    await commitPass(wt, "t1", 1);
    mainCommit("list.txt", "a\nb\ntheirs\n");
    const result = await mergeTip(wt);
    expect(result.kind).toBe("merged");
    expect(readFileSync(join(wt.path, "list.txt"), "utf8")).toBe("a\nb\nours\ntheirs\n");
    expect(git(wt.path, "status", "--porcelain")).toBe("");
  });

  test("a line that both sides changed is a conflict that names its file and stays open", async () => {
    const wt = await open();
    writeFileSync(join(wt.path, "code.txt"), "ONE\ntwo\n");
    writeFileSync(join(wt.path, "list.txt"), "a\nb\nours\n");
    await commitPass(wt, "t1", 1);
    mainCommit("code.txt", "uno\ntwo\n");
    mainCommit("list.txt", "a\nb\ntheirs\n");
    const result = await mergeTip(wt);
    expect(result).toMatchObject({ kind: "conflict", files: ["code.txt"] });
    if (result.kind === "conflict") expect(result.output).toContain("code.txt");
    // The list that only grew is merged already; the merge is still open.
    expect(readFileSync(join(wt.path, "list.txt"), "utf8")).toBe("a\nb\nours\ntheirs\n");
    expect(git(wt.path, "rev-parse", "-q", "--verify", "MERGE_HEAD")).not.toBe("");
  });

  test("a resolved conflict is committed by the next pass and merges clean", async () => {
    const wt = await open();
    writeFileSync(join(wt.path, "code.txt"), "ONE\ntwo\n");
    await commitPass(wt, "t1", 1);
    mainCommit("code.txt", "uno\ntwo\n");
    expect((await mergeTip(wt)).kind).toBe("conflict");
    writeFileSync(join(wt.path, "code.txt"), "resolved\ntwo\n");
    expect((await commitPass(wt, "t1", 2)).ok).toBe(true);
    expect(await mergeTip(wt)).toEqual({ kind: "unmoved" });
  });
});

describe("openWorktree", () => {
  test("an earlier branch that sits on the tip is the start and keeps its commits", async () => {
    const first = await open();
    writeFileSync(join(first.path, "mine.txt"), "mine\n");
    const done = await commitPass(first, "t1", 1);
    await removeWorktree(first);
    worktree = undefined;
    const second = await open();
    expect(git(second.path, "rev-parse", "HEAD").trim()).toBe(done.ok ? done.commit : "");
  });

  test("an earlier branch that does not sit on the tip starts again from the tip", async () => {
    const first = await open();
    writeFileSync(join(first.path, "mine.txt"), "mine\n");
    await commitPass(first, "t1", 1);
    await removeWorktree(first);
    worktree = undefined;
    mainCommit("other.txt", "x\n");
    const second = await open();
    expect(git(second.path, "rev-parse", "HEAD").trim()).toBe(
      git(target, "rev-parse", "main").trim(),
    );
  });
});
