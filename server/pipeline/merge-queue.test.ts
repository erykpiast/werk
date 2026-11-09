// The named behaviours of the merge queue, against real git repositories.
// See #build-merge, #build-merge-red and #build-conflict.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeTicket } from "./merge-queue";

let work: string;
let target: string;

const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString().trim();
};
const commitFile = (cwd: string, name: string, text: string) => {
  writeFileSync(join(cwd, name), text);
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", `add ${name}`);
};
/** A branch with one file added on top of the main line's tip. */
const branchWith = (branch: string, name: string, text: string) => {
  git(target, "checkout", "--quiet", "-b", branch);
  commitFile(target, name, text);
  git(target, "checkout", "--quiet", "main");
};
const request = (branch: string, checks: string[] = ["test"]) => ({ target, branch, checks });
const head = (ref: string) => git(target, "rev-parse", ref);

beforeEach(() => {
  process.env.WERK_GIT_PAUSE_MS = "1";
  work = realpathSync(mkdtempSync(join(tmpdir(), "werk-merge-test-")));
  target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), "test:\n\t@true\n");
  writeFileSync(join(target, "shared.txt"), "base\n");
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
});
afterEach(() => {
  delete process.env.WERK_GIT_PAUSE_MS;
  rmSync(work, { recursive: true, force: true });
});

describe("merge queue", () => {
  test("a green branch moves the main line, and the checkout follows by fast-forward", async () => {
    branchWith("b1", "one.txt", "1\n");
    const before = head("main");
    const outcome = await mergeTicket(request("b1"));
    expect(outcome).toMatchObject({ kind: "merged", base: before, red: [] });
    expect(head("main")).toBe((outcome as { commit: string }).commit);
    expect(git(target, "show", "main:one.txt")).toBe("1");
    // The checkout holds the file: it followed the main line.
    expect(git(target, "status", "--porcelain")).toBe("");
    expect(git(target, "worktree", "list").split("\n")).toHaveLength(1);
  });

  test("the branch is merged with the main line's tip, so both changes are on the main line", async () => {
    branchWith("b1", "one.txt", "1\n");
    commitFile(target, "tip.txt", "t\n");
    expect((await mergeTicket(request("b1"))).kind).toBe("merged");
    expect(git(target, "show", "main:one.txt")).toBe("1");
    expect(git(target, "show", "main:tip.txt")).toBe("t");
  });

  test("a main line with no checkout of it moves by the guarded ref update", async () => {
    branchWith("b1", "one.txt", "1\n");
    git(target, "checkout", "--quiet", "-b", "elsewhere");
    expect((await mergeTicket(request("b1"))).kind).toBe("merged");
    expect(git(target, "show", "main:one.txt")).toBe("1");
  });

  test("a red check does not stop the merge and is named in the outcome", async () => {
    writeFileSync(join(target, "Makefile"), "test:\n\t@true\nlint:\n\t@false\n");
    git(target, "commit", "--quiet", "-am", "lint fails");
    branchWith("b1", "one.txt", "1\n");
    const outcome = await mergeTicket(request("b1", ["test", "lint"]));
    expect(outcome).toMatchObject({ kind: "merged", red: ["lint"] });
    expect(git(target, "show", "main:one.txt")).toBe("1");
  });

  test("each check runs once on the merged tree", async () => {
    const counter = join(work, "count");
    writeFileSync(join(target, "Makefile"), `test:\n\t@echo run >> ${counter}\n`);
    git(target, "commit", "--quiet", "-am", "count runs");
    branchWith("b1", "one.txt", "1\n");
    await mergeTicket(request("b1"));
    expect((await Bun.file(counter).text()).trim().split("\n")).toHaveLength(1);
  });

  test("a conflict sends the ticket back and moves nothing", async () => {
    git(target, "checkout", "--quiet", "-b", "b1");
    commitFile(target, "shared.txt", "branch\n");
    git(target, "checkout", "--quiet", "main");
    commitFile(target, "shared.txt", "main\n");
    const before = head("main");
    const outcome = await mergeTicket(request("b1"));
    expect(outcome.kind).toBe("conflict");
    expect((outcome as { output: string }).output).toContain("shared.txt");
    expect(head("main")).toBe(before);
    expect(git(target, "worktree", "list").split("\n")).toHaveLength(1);
  });

  test("two branches that each add a line to the end of one list both merge with no conflict", async () => {
    git(target, "checkout", "--quiet", "-b", "b1");
    commitFile(target, "shared.txt", "base\nfrom-b1\n");
    git(target, "checkout", "--quiet", "main");
    commitFile(target, "shared.txt", "base\nfrom-main\n");
    const outcome = await mergeTicket(request("b1"));
    expect(outcome.kind).toBe("merged");
    expect(git(target, "show", "main:shared.txt")).toBe("base\nfrom-main\nfrom-b1");
  });

  test("a red check carries its output for the follow-up ticket", async () => {
    writeFileSync(join(target, "Makefile"), "test:\n\t@echo boom; false\n");
    git(target, "add", "-A");
    git(target, "commit", "--quiet", "-m", "red");
    branchWith("b1", "one.txt", "1\n");
    const outcome = await mergeTicket(request("b1"));
    expect(outcome).toMatchObject({ kind: "merged", red: ["test"] });
    expect((outcome as { reds: { output: string }[] }).reds[0]?.output).toContain("boom");
  });

  test("a main line moved by hand during the merge is not overwritten", async () => {
    writeFileSync(
      join(target, "Makefile"),
      `test:\n\t@git -c user.name=t -c user.email=t@t -C ${target} commit --quiet --allow-empty -m by-hand\n`,
    );
    git(target, "commit", "--quiet", "-am", "moves main in its check");
    branchWith("b1", "one.txt", "1\n");
    const outcome = await mergeTicket(request("b1"));
    expect(outcome.kind).toBe("moved");
    expect(git(target, "log", "-1", "--format=%s", "main")).toBe("by-hand");
    expect(
      Bun.spawnSync(["git", "cat-file", "-e", "main:one.txt"], { cwd: target }).exitCode,
    ).not.toBe(0);
  });

  test("a checkout whose local changes block the fast-forward stops, and nothing moves", async () => {
    branchWith("b1", "one.txt", "1\n");
    writeFileSync(join(target, "one.txt"), "mine, not committed\n");
    const before = head("main");
    const outcome = await mergeTicket(request("b1"));
    expect(outcome.kind).toBe("blocked");
    expect(head("main")).toBe(before);
    expect(await Bun.file(join(target, "one.txt")).text()).toBe("mine, not committed\n");
  });

  test("a branch that does not exist is broken, and no worktree is left", async () => {
    const outcome = await mergeTicket(request("nope"));
    expect(outcome).toMatchObject({ kind: "broken" });
    expect(git(target, "worktree", "list").split("\n")).toHaveLength(1);
  });
});
