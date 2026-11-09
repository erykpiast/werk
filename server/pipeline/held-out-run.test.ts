// The named behaviours of a held-out run, against the fake binder and a real git target.
// See #val-heldout-binder, #val-heldout-bind-new, #val-heldout-notrun, #val-heldout-unbuilt,
// #val-heldout-install, #val-heldout-worktree-life and #val-heldout-base-env.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE_ENV } from "./held-out";
import { type HeldOutRequest, keptDir, runHeldOut } from "./held-out-run";
import { createPortPool } from "./ports";
import type { Step } from "./steps";

let dir: string;
let target: string;
let mapDir: string;
let script: string;

const git = (...args: string[]) => {
  const run = Bun.spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd: target },
  );
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return run.stdout.toString().trim();
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-heldout-test-"));
  target = join(dir, "target");
  mapDir = join(dir, "map");
  script = join(dir, "script.json");
  Bun.spawnSync(["mkdir", "-p", target, mapDir]);
  git("init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), "e2e:\n\t@bun $(E2E_ARGS)\n");
  writeFileSync(join(target, "app.txt"), "product\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "base");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const steps: Step[] = [
  { id: "s1", text: "Given a\nWhen b\nThen c", cards: {} },
  { id: "s2", text: "Given d\nWhen e\nThen f", cards: {} },
];

const result = (report: unknown) => ({
  event: { type: "result", result: JSON.stringify(report), total_cost_usd: 0, usage: {} },
});
const edit = (path: string, content: string) => ({ edit: { path, content } });
const passing = "process.exit(0);\n";
const writeScript = (replies: unknown[][], extra: Record<string, unknown> = {}) =>
  writeFileSync(script, JSON.stringify({ roles: { binder: { replies, ...extra } } }));

const request = (over: Partial<HeldOutRequest> = {}): HeldOutRequest => ({
  target,
  commit: git("rev-parse", "HEAD"),
  ticketId: "build/25",
  steps: [steps[0] as Step],
  mapDir,
  run: "r1",
  baseEnv: { PATH: process.env.PATH, WERK_AGENT_SCRIPT: script },
  pool: createPortPool({ first: 41100, last: 41199 }, 10),
  install: async () => ({ ok: true }),
  ...over,
});

const launches = () =>
  existsSync(`${script}.launches.jsonl`)
    ? readFileSync(`${script}.launches.jsonl`, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];

const worktrees = () =>
  git("worktree", "list", "--porcelain")
    .split("\n")
    .filter((l) => l.startsWith("worktree "));

describe("runHeldOut", () => {
  test("a binder that writes a passing test gives a green step, and a new commit binds nothing", async () => {
    writeScript([
      [
        edit("held-out/s1.e2e.ts", passing),
        edit("held-out/setup.sh", 'mkdir -p "$WERK_HELDOUT_BASE/project"\n'),
        result({ steps: [{ step: "s1", status: "bound" }] }),
      ],
    ]);
    const first = await runHeldOut(request());
    expect(first.steps).toEqual([{ step: "s1", result: "green" }]);
    expect(first.bound).toEqual(["s1"]);
    expect(existsSync(join(keptDir(mapDir, "build/25"), "s1.e2e.ts"))).toBe(true);

    writeFileSync(join(target, "more.txt"), "more\n");
    git("add", "-A");
    git("commit", "--quiet", "-m", "next");
    const second = await runHeldOut(request({ commit: git("rev-parse", "HEAD") }));
    expect(second.steps).toEqual([{ step: "s1", result: "green" }]);
    expect(second.bound).toEqual([]);
    expect(launches().filter((l) => l.type === "launch")).toHaveLength(1);
  });

  test("a bound test that exits nonzero is a red step", async () => {
    writeScript([
      [
        edit("held-out/s1.e2e.ts", "process.exit(1);\n"),
        result({ steps: [{ step: "s1", status: "bound" }] }),
      ],
    ]);
    const out = await runHeldOut(request());
    expect(out.steps).toEqual([{ step: "s1", result: "red" }]);
  });

  test("a binder session that times out leaves its steps not run, and keeps none of its files", async () => {
    writeScript([[{ sleep: 20000 }]], { hang: true });
    const out = await runHeldOut(request({ binderTimeoutMs: 400 }));
    expect(out.steps[0]).toMatchObject({ step: "s1", result: "not-run" });
    expect(out.steps[0]?.reason).toContain("time limit");
    expect(existsSync(keptDir(mapDir, "build/25"))).toBe(false);
  });

  test("a binder that edits a product file voids its report, and its steps are not run", async () => {
    writeScript([
      [
        edit("held-out/s1.e2e.ts", passing),
        edit("app.txt", "changed to fit the test\n"),
        result({ steps: [{ step: "s1", status: "bound" }] }),
      ],
    ]);
    const out = await runHeldOut(request());
    expect(out.steps[0]).toMatchObject({ result: "not-run" });
    expect(out.steps[0]?.reason).toContain("app.txt");
    expect(existsSync(keptDir(mapDir, "build/25"))).toBe(false);
  });

  test("a step whose capability belongs to an unmerged ticket is not run", async () => {
    writeScript([
      [result({ steps: [{ step: "s1", status: "missing-capability", capability: "build pass" }] })],
    ]);
    const out = await runHeldOut(
      request({ unmergedOwner: (c) => (c === "build pass" ? "build/9" : undefined) }),
    );
    expect(out.steps[0]).toMatchObject({ result: "not-run", capability: "build pass" });
    expect(out.steps[0]?.reason).toContain("build/9");
  });

  test("a missing capability that no unmerged ticket owns is a red step", async () => {
    writeScript([
      [result({ steps: [{ step: "s1", status: "missing-capability", capability: "board" }] })],
    ]);
    const out = await runHeldOut(request());
    expect(out.steps[0]).toMatchObject({ result: "red", capability: "board" });
  });

  test("a binder that reports a binder error leaves the step not run, whatever file it left", async () => {
    writeScript([
      [
        edit("held-out/s1.e2e.ts", passing),
        result({ steps: [{ step: "s1", status: "binder-error", note: "no locator" }] }),
      ],
    ]);
    const out = await runHeldOut(request());
    expect(out.steps[0]).toMatchObject({ result: "not-run" });
    expect(existsSync(join(keptDir(mapDir, "build/25"), "s1.e2e.ts"))).toBe(false);
  });

  test("a failed install makes every step not run and starts no binder", async () => {
    writeScript([[result({ steps: [] })]]);
    writeFileSync(join(target, "package.json"), "{}\n");
    git("add", "-A");
    git("commit", "--quiet", "-m", "manifest");
    const out = await runHeldOut(
      request({
        commit: git("rev-parse", "HEAD"),
        steps,
        install: async () => ({ ok: false, output: "lockfile out of date" }),
      }),
    );
    expect(out.steps.map((s) => s.result)).toEqual(["not-run", "not-run"]);
    expect(out.steps[0]?.reason).toContain("lockfile out of date");
    expect(launches()).toEqual([]);
  });

  test("the base folder path is in the binder's launch environment, and the folder is empty", async () => {
    writeScript([
      [
        { run: { command: 'test -z "$(ls -A "$WERK_HELDOUT_BASE")"' } },
        edit("held-out/s1.e2e.ts", passing),
        result({ steps: [{ step: "s1", status: "bound" }] }),
      ],
    ]);
    await runHeldOut(request());
    const launch = launches().find((l) => l.type === "launch");
    const path = launch.env[BASE_ENV] as string;
    expect(path).toMatch(/werk-heldout-base-/);
    expect(launch.env.WERK_PORT_FIRST).toBeDefined();
    expect(launches().find((l) => l.type === "run")?.code).toBe(0);
    expect(existsSync(path)).toBe(false);
  });

  test("a slow bound test still finds its worktree after the binder session ends", async () => {
    const slow =
      "await Bun.sleep(800);\nprocess.exit(require('node:fs').existsSync('held-out/s1.e2e.ts') ? 0 : 1);\n";
    writeScript([
      [edit("held-out/s1.e2e.ts", slow), result({ steps: [{ step: "s1", status: "bound" }] })],
    ]);
    const out = await runHeldOut(request());
    expect(out.steps).toEqual([{ step: "s1", result: "green" }]);
  });

  test("the worktree and the port range are gone when the run ends", async () => {
    writeScript([
      [edit("held-out/s1.e2e.ts", passing), result({ steps: [{ step: "s1", status: "bound" }] })],
    ]);
    const pool = createPortPool({ first: 41100, last: 41199 }, 10);
    await runHeldOut(request({ pool }));
    expect(worktrees()).toHaveLength(1);
    expect(pool.held().size).toBe(0);
    expect(readdirSync(keptDir(mapDir, "build/25")).sort()).toEqual(["s1.e2e.ts"]);
  });

  test("a step marked not run is not bound", async () => {
    writeScript([[result({ steps: [] })]]);
    const marked: Step = { ...(steps[0] as Step), notRun: "card changed" };
    const out = await runHeldOut(request({ steps: [marked] }));
    expect(out.steps[0]).toMatchObject({ result: "not-run", reason: "card changed" });
    expect(launches()).toEqual([]);
  });

  test("a commit that does not exist leaves every step not run", async () => {
    const out = await runHeldOut(request({ commit: "0".repeat(40) }));
    expect(out.steps[0]?.result).toBe("not-run");
  });
});

describe("runHeldOut gate", () => {
  const bindS1 = (content: string) => [
    edit("held-out/s1.e2e.ts", content),
    result({ steps: [{ step: "s1", status: "bound" }] }),
  ];
  const keptFile = () => join(keptDir(mapDir, "build/25"), "s1.e2e.ts");

  test("a red kept test that a fresh binding makes green counts the step green", async () => {
    writeScript([bindS1(passing), bindS1(passing)]);
    await runHeldOut(request());
    writeFileSync(keptFile(), "process.exit(1);\n");
    const out = await runHeldOut(request());
    expect(out.steps).toEqual([{ step: "s1", result: "green" }]);
    expect(out.bound).toEqual(["s1"]);
    expect(readFileSync(keptFile(), "utf8")).toBe(passing);
    expect(launches().filter((l) => l.type === "launch")).toHaveLength(2);
  });

  test("a red kept test that a fresh binding leaves red is red with both outputs, and binds once", async () => {
    writeScript([bindS1(passing), bindS1("console.log('second');process.exit(1);\n")]);
    await runHeldOut(request());
    writeFileSync(keptFile(), "console.log('first');process.exit(1);\n");
    const out = await runHeldOut(request());
    expect(out.steps[0]?.result).toBe("red");
    expect(out.steps[0]?.reason).toContain("first");
    expect(out.steps[0]?.reason).toContain("second");
    expect(launches().filter((l) => l.type === "launch")).toHaveLength(2);
  });

  test("a test bound in this run that fails is not bound again", async () => {
    writeScript([bindS1("process.exit(1);\n"), bindS1(passing)]);
    const out = await runHeldOut(request());
    expect(out.steps[0]?.result).toBe("red");
    expect(launches().filter((l) => l.type === "launch")).toHaveLength(1);
  });

  test("a step whose test is green on the base commit too leaves the gate", async () => {
    writeScript([bindS1(passing)]);
    const out = await runHeldOut(request({ baseCommit: git("rev-parse", "HEAD") }));
    expect(out.steps[0]).toMatchObject({ step: "s1", result: "green" });
    expect(out.steps[0]?.left).toContain("base commit");
  });

  test("a step whose test is red on the base commit stays in the gate", async () => {
    writeScript([bindS1("process.exit(require('node:fs').existsSync('feature.txt') ? 0 : 1);\n")]);
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(target, "feature.txt"), "x\n");
    git("add", "-A");
    git("commit", "--quiet", "-m", "feature");
    const out = await runHeldOut(request({ commit: git("rev-parse", "HEAD"), baseCommit: base }));
    expect(out.steps).toEqual([{ step: "s1", result: "green" }]);
  });
});
