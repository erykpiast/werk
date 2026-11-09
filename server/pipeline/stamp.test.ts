import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { takeStamp } from "./stamp";

let root: string;
let repo: string;
let board: string;
const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: repo });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "werk-stamp-"));
  repo = join(root, "code");
  board = join(root, "board");
  mkdirSync(repo);
  mkdirSync(board);
  git("init", "--quiet");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  writeFileSync(join(repo, "a.ts"), "one\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "first");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("takeStamp", () => {
  test("a clean tree holds the commit and no hash", () => {
    const head = git("rev-parse", "HEAD").stdout.toString().trim();
    expect(takeStamp(board, repo)).toEqual({ commit: head });
  });

  test("a tree with an uncommitted change holds the commit and a hash, and the patch holds the change", () => {
    const head = git("rev-parse", "HEAD").stdout.toString().trim();
    writeFileSync(join(repo, "a.ts"), "two\n");
    const stamp = takeStamp(board, repo);
    expect(stamp.commit).toBe(head);
    expect(stamp.hash).toMatch(/^[0-9a-f]{16}$/);
    const patch = readFileSync(join(board, "patches", `${stamp.hash}.patch`), "utf8");
    expect(patch).toContain("-one");
    expect(patch).toContain("+two");
  });

  test("a new file counts as a change, the map folder does not, and the same change gives the same hash", () => {
    mkdirSync(join(repo, ".werk"));
    writeFileSync(join(repo, ".werk", "log.jsonl"), "x");
    expect(takeStamp(board, repo).hash).toBeUndefined();
    writeFileSync(join(repo, "b.ts"), "new\n");
    const first = takeStamp(board, repo);
    expect(readFileSync(join(board, "patches", `${first.hash}.patch`), "utf8")).toContain("+new");
    expect(takeStamp(board, repo).hash).toBe(first.hash);
    writeFileSync(join(repo, "b.ts"), "newer\n");
    expect(takeStamp(board, repo).hash).not.toBe(first.hash);
  });

  test("a folder that is no repository fails with the git error", () => {
    expect(() => takeStamp(board, board)).toThrow("git rev-parse failed");
  });
});
