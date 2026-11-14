// Held-out steps of build/25: the held-out runner, with a scripted binder and a real git target.
// Each test copies $WERK_BASE into its own folder and builds its target and map folder inside the copy.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binderTimeoutMs } from "../server/pipeline/held-out";
import { type HeldOutRequest, keptDir, runHeldOut } from "../server/pipeline/held-out-run";
import { createPortPool } from "../server/pipeline/ports";
import type { Step } from "../server/pipeline/steps";

setDefaultTimeout(120000);
const root = join(import.meta.dirname, "..");
const fakeBin = join(root, "test", "fake-bin");
const base = process.env.WERK_BASE as string;
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

type Ctx = { dir: string; target: string; mapDir: string; script: string };
const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd },
  );
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString().trim();
};
const fresh = (withPackage = false): Ctx => {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-b25-"));
  made.push(dir);
  cpSync(base, join(dir, "project"), { recursive: true });
  const target = join(dir, "target");
  const mapDir = join(dir, "project", ".werk");
  mkdirSync(target, { recursive: true });
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), "e2e:\n\t@bun $(E2E_ARGS)\n");
  writeFileSync(join(target, "app.txt"), "product\n");
  if (withPackage) {
    writeFileSync(join(target, "package.json"), "{}\n");
    writeFileSync(join(target, "bun.lock"), "{}\n");
  }
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  return { dir, target, mapDir, script: join(dir, "script.json") };
};
const step = (id: string): Step => ({ id, text: `Given ${id}\nWhen b\nThen c`, cards: {} });
const result = (report: unknown) => ({
  event: { type: "result", result: JSON.stringify(report), total_cost_usd: 0, usage: {} },
});
const edit = (path: string, content: string) => ({ edit: { path, content } });
const passing = "process.exit(0);\n";
const writeScript = (c: Ctx, replies: unknown[][], extra: Record<string, unknown> = {}) =>
  writeFileSync(c.script, JSON.stringify({ roles: { binder: { replies, ...extra } } }));
const request = (c: Ctx, steps: Step[], over: Partial<HeldOutRequest> = {}): HeldOutRequest => ({
  target: c.target,
  commit: git(c.target, "rev-parse", "HEAD"),
  ticketId: "build/25",
  steps,
  mapDir: c.mapDir,
  run: "r1",
  baseEnv: {
    PATH: `${fakeBin}:${process.env.PATH}`,
    HOME: c.dir,
    WERK_AGENT_SCRIPT: c.script,
    WERK_PORT_FIRST: String(first),
    WERK_PORT_LAST: String(last),
  },
  pool: createPortPool({ first, last }, Math.min(10, last - first + 1)),
  install: async () => ({ ok: true }),
  ...over,
});
const launches = (c: Ctx) =>
  existsSync(`${c.script}.launches.jsonl`)
    ? readFileSync(`${c.script}.launches.jsonl`, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
const worktrees = (c: Ctx) =>
  git(c.target, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((l) => l.startsWith("worktree "));

describe("build/25", () => {
  test("25.1 a scripted binder writes passing tests and a later run reuses them", async () => {
    const c = fresh(true);
    const [s1, s2] = [step("s1"), step("s2")] as [Step, Step];
    writeScript(c, [
      [
        edit("held-out/s1.e2e.ts", passing),
        edit("held-out/s2.e2e.ts", passing),
        edit("held-out/setup.sh", 'mkdir -p "$WERK_HELDOUT_BASE/project"\n'),
        result({ steps: [{ step: "s1", status: "bound" }, { step: "s2", status: "bound" }] }),
      ],
    ]);
    const installs: boolean[] = [];
    const install = async (_cwd: string, frozen: boolean) => {
      installs.push(frozen);
      return { ok: true as const };
    };
    const one = await runHeldOut(request(c, [s1, s2], { install }));
    expect(one.steps.map((s) => s.result)).toEqual(["green", "green"]);
    expect(installs).toEqual([true]);
    expect(worktrees(c)).toHaveLength(1);

    writeFileSync(join(c.target, "more.txt"), "more\n");
    git(c.target, "add", "-A");
    git(c.target, "commit", "--quiet", "-m", "next");
    const two = await runHeldOut(request(c, [s1, s2], { install }));
    expect(two.steps.map((s) => s.result)).toEqual(["green", "green"]);
    expect(two.bound).toEqual([]);
    expect(launches(c).filter((l) => l.type === "launch")).toHaveLength(1);
    expect(worktrees(c)).toHaveLength(1);
  });

  test("25.2 a binder that does not finish in its limit leaves all steps not run", async () => {
    const c = fresh();
    const steps = [step("s1"), step("s2"), step("s3")];
    expect(binderTimeoutMs(3)).toBeGreaterThan(binderTimeoutMs(1));
    writeScript(c, [[{ sleep: 20000 }]], { hang: true });
    const out = await runHeldOut(request(c, steps, { binderTimeoutMs: 400 }));
    expect(out.steps.map((s) => s.result)).toEqual(["not-run", "not-run", "not-run"]);
    expect(out.steps.some((s) => s.result === "red")).toBe(false);
    expect(worktrees(c)).toHaveLength(1);
  });

  test("25.3 a binder that edits a product file has its report voided", async () => {
    const c = fresh();
    writeScript(c, [
      [
        edit("held-out/s1.e2e.ts", passing),
        edit("held-out/s2.e2e.ts", passing),
        edit("app.txt", "changed to fit the test\n"),
        result({ steps: [{ step: "s1", status: "bound" }, { step: "s2", status: "bound" }] }),
      ],
    ]);
    const out = await runHeldOut(request(c, [step("s1"), step("s2")]));
    expect(out.steps.map((s) => s.result)).toEqual(["not-run", "not-run"]);
    for (const s of out.steps) expect(s.reason).toContain("app.txt");
    expect(existsSync(keptDir(c.mapDir, "build/25"))).toBe(false);
  });

  test("25.4 a missing capability of an unmerged ticket is not run and a passing step is green", async () => {
    const c = fresh();
    writeScript(c, [
      [
        edit("held-out/s2.e2e.ts", passing),
        result({
          steps: [
            { step: "s1", status: "missing-capability", capability: "board badge" },
            { step: "s2", status: "bound" },
          ],
        }),
      ],
    ]);
    const out = await runHeldOut(
      request(c, [step("s1"), step("s2")], {
        unmergedOwner: (cap) => (cap === "board badge" ? "build/38" : undefined),
      }),
    );
    expect(out.steps[0]).toMatchObject({ step: "s1", result: "not-run", capability: "board badge" });
    expect(out.steps[0]?.reason).toContain("board badge");
    expect(out.steps[1]).toEqual({ step: "s2", result: "green" });
  });

  test("25.5 a failed install leaves every step not run with a binder error", async () => {
    const c = fresh(true);
    writeScript(c, [[result({ steps: [] })]]);
    const out = await runHeldOut(
      request(c, [step("s1"), step("s2")], {
        install: async () => ({ ok: false, output: "lockfile out of date" }),
      }),
    );
    expect(out.steps.map((s) => s.result)).toEqual(["not-run", "not-run"]);
    for (const s of out.steps) expect(s.reason).toContain("binder error");
    expect(launches(c)).toEqual([]);
  });

  test("25.6 a failing test ends red and a slow test finds its worktree", async () => {
    const c = fresh();
    const marker = join(c.dir, "slow-marker.txt");
    const slow = `import { cpSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
await Bun.sleep(1500);
const base = process.env.WERK_HELDOUT_BASE as string;
const copy = mkdtempSync(join(tmpdir(), "werk-heldout-b25-slow-"));
cpSync(base, copy, { recursive: true });
const ok = existsSync("held-out/s1.e2e.ts") && existsSync(join(copy, "project", ".git"));
writeFileSync(${JSON.stringify(marker)}, process.cwd());
process.exit(ok ? 0 : 1);
`;
    const setup = `mkdir -p "$WERK_HELDOUT_BASE/project"\ngit -C "$WERK_HELDOUT_BASE/project" init -q\n`;
    writeScript(c, [
      [
        { run: { command: 'test -z "$(ls -A "$WERK_HELDOUT_BASE")"' } },
        edit("held-out/s1.e2e.ts", "process.exit(1);\n"),
        edit("held-out/s2.e2e.ts", slow),
        edit("held-out/setup.sh", setup),
        result({ steps: [{ step: "s1", status: "bound" }, { step: "s2", status: "bound" }] }),
      ],
    ]);
    const out = await runHeldOut(request(c, [step("s1"), step("s2")]));
    expect(out.steps).toEqual([
      { step: "s1", result: "red" },
      { step: "s2", result: "green" },
    ]);
    const launch = launches(c).find((l) => l.type === "launch");
    expect(launch.env.WERK_HELDOUT_BASE).toMatch(/werk-heldout-base-/);
    expect(launches(c).find((l) => l.type === "run")?.code).toBe(0);
    const wt = readFileSync(marker, "utf8");
    const kept = keptDir(c.mapDir, "build/25");
    expect(kept.startsWith(wt)).toBe(false);
    expect(existsSync(join(kept, "s1.e2e.ts"))).toBe(true);
    expect(existsSync(join(kept, "s2.e2e.ts"))).toBe(true);
    expect(existsSync(wt)).toBe(false);
  });
});
