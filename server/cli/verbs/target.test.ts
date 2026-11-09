import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject } from "../../../test/project";

const project = freshProject();
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(branch: string, commit: boolean): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-target-")));
  made.push(dir);
  const git = (...args: string[]) => {
    const r = Bun.spawnSync(["git", ...args], { cwd: dir });
    if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  };
  git("init", "--quiet", "-b", branch);
  if (commit) {
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "x",
    );
  }
  return dir;
}

const boardPath = () => join(project.dir, ".werk", "board.jsonl");
const board = () => (existsSync(boardPath()) ? readFileSync(boardPath(), "utf8") : "");

describe("target", () => {
  test("prints that no target is set", () => {
    const r = project.run(["target"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("no target is set");
  });

  test("sets a repository with a main branch, and the latest one wins", () => {
    const a = repo("main", true);
    const b = repo("master", true);
    expect(project.run(["target", a]).code).toBe(0);
    expect(project.run(["target"]).out).toContain(a);
    expect(project.run(["target", b]).code).toBe(0);
    expect(project.run(["target"]).out).toContain(b);
  });

  test("accepts an empty repository whose HEAD names main", () => {
    const dir = repo("main", false);
    expect(project.run(["target", dir]).code).toBe(0);
  });

  test("refuses an empty repository whose HEAD names another branch", () => {
    const r = project.run(["target", repo("trunk", false)]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("no main line");
  });

  test("refuses the store, a sub-folder, a trunk repository and a plain folder, and appends nothing", () => {
    const sub = join(repo("main", true), "inner");
    mkdirSync(sub);
    const plain = mkdtempSync(join(tmpdir(), "werk-plain-"));
    made.push(plain);
    const cases: [string, string][] = [
      [join(project.dir, ".werk"), "overlaps werk's store"],
      [project.dir, "overlaps werk's store"],
      [sub, "not its top folder"],
      [repo("trunk", true), "no main line"],
      [plain, "not a git repository"],
      [join(plain, "missing"), "not a folder"],
    ];
    for (const [path, rule] of cases) {
      const r = project.run(["target", path]);
      expect(r.code).toBe(1);
      expect(r.err).toContain(rule);
    }
    expect(board()).toBe("");
  });

  test("an unknown flag exits 2 with the usage line, and appends nothing", () => {
    const r = project.run(["target", "--bogus"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("werk target");
    expect(board()).toBe("");
  });

  test("a read passes over an unknown line and warns about a broken one", () => {
    const a = repo("main", true);
    Bun.write(
      boardPath(),
      `{"type":"ticket_moved","id":"t"}\n{"type":"target_set","path":"rel"}\n{"type":"target_set","path":"${a}"}\n`,
    );
    const r = project.run(["target"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("warning: board log line 2:");
    expect(r.out).toContain(a);
    expect(r.out.indexOf("warning")).toBeLessThan(r.out.indexOf("target:"));
  });
});
