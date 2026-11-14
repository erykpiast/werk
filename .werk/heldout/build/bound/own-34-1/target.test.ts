import { afterAll, describe, expect, test } from "bun:test";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.env.WERK_BASE as string;
const mainFile = join(import.meta.dirname, "..", "server", "cli", "main.ts");
const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

function scratch(prefix: string): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  made.push(d);
  return d;
}
function project(): string {
  const d = scratch("werk-heldout-target-");
  cpSync(base, d, { recursive: true });
  return d;
}
function repo(branch: string, commit: boolean): string {
  const d = scratch("werk-heldout-repo-");
  Bun.spawnSync(["git", "init", "-q", "-b", branch], { cwd: d });
  if (commit) {
    Bun.spawnSync(
      [
        "git",
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "x",
      ],
      { cwd: d },
    );
  }
  return d;
}
function werk(dir: string, ...argv: string[]) {
  const r = Bun.spawnSync([process.execPath, mainFile, ...argv], { cwd: dir });
  const out = r.stdout.toString();
  const err = r.stderr.toString();
  return { code: r.exitCode, out, err, all: out + err };
}
const logPath = (dir: string) => join(dir, ".werk", "board.jsonl");
const lines = (dir: string) =>
  existsSync(logPath(dir))
    ? readFileSync(logPath(dir), "utf8")
        .split("\n")
        .filter((l) => l !== "").length
    : 0;

describe("02.1 set, print, replace", () => {
  test("the latest target wins", () => {
    const p = project();
    const a = repo("main", true);
    const b = repo("master", true);
    expect(werk(p, "target", a).code).toBe(0);
    expect(werk(p, "target").out).toContain(a);
    expect(werk(p, "target", b).code).toBe(0);
    const out = werk(p, "target").out;
    expect(out).toContain(b);
    expect(out).not.toContain(a);
  });
});

describe("02.2 no target", () => {
  test("says none is set and exits 0", () => {
    const r = werk(project(), "target");
    expect(r.code).toBe(0);
    expect(r.out).toContain("no target is set");
  });
});

describe("02.3 refused paths", () => {
  test("each refusal exits 1 with its rule and records nothing", () => {
    const p = project();
    const a = repo("main", true);
    expect(werk(p, "target", a).code).toBe(0);
    const before = lines(p);
    expect(before).toBeGreaterThan(0);

    const store = werk(p, "target", join(p, ".werk"));
    expect(store.code).toBe(1);
    expect(store.all).toContain("overlaps werk's store");

    const inner = join(repo("main", true), "inner");
    mkdirSync(inner);
    const sub = werk(p, "target", inner);
    expect(sub.code).toBe(1);
    expect(sub.all).toContain("not its top folder");

    const trunk = werk(p, "target", repo("trunk", true));
    expect(trunk.code).toBe(1);
    expect(trunk.all).toContain("no main line");

    expect(lines(p)).toBe(before);
    expect(werk(p, "target").out).toContain(a);
  });
});

describe("02.4 empty repository naming main", () => {
  test("is accepted", () => {
    const p = project();
    const d = repo("main", false);
    expect(werk(p, "target", d).code).toBe(0);
    expect(werk(p, "target").out).toContain(d);
  });
});

describe("02.5 malformed call", () => {
  test("an unknown flag exits 2 with the usage line and changes nothing", () => {
    const p = project();
    const a = repo("main", true);
    werk(p, "target", a);
    const r = werk(p, "target", "--bogus");
    expect(r.code).toBe(2);
    expect(r.all).toContain("werk target");
    expect(werk(p, "target").out).toContain(a);
  });
});

describe("02.6 damaged board log", () => {
  test("warns once for the broken line, not for the unknown type", () => {
    const p = project();
    const a = repo("main", true);
    expect(werk(p, "target", a).code).toBe(0); // line 1
    appendFileSync(logPath(p), `{"type":"a_type_werk_does_not_know","id":"t"}\n`); // line 2
    appendFileSync(logPath(p), `{"type":"target_set","path":"relative"}\n`); // line 3
    const r = werk(p, "target");
    expect(r.code).toBe(0);
    const warnings = r.out.split("\n").filter((l) => l.includes("warning"));
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain("3");
    expect(warnings[0]).toContain("absolute");
    expect(r.out).not.toContain("a_type_werk_does_not_know");
    expect(r.out).toContain(a);
  });
});
