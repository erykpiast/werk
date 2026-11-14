import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRODUCTION_CHECKS, recordCheck, runCheck } from "../server/pipeline/check-run";
import { openPipelineLog } from "../server/pipeline/log";
import { createPortPool } from "../server/pipeline/ports";

setDefaultTimeout(60000);
const base = process.env.WERK_BASE as string;
const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const git = (cwd: string, ...a: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd });

/** A target repository: a git repository with a Makefile. */
function target(makefile: string): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-chk-")));
  made.push(d);
  git(d, "init", "-q", "-b", "main");
  writeFileSync(join(d, "Makefile"), makefile);
  git(d, "add", "-A");
  git(d, "commit", "-q", "-m", "m");
  return d;
}
/** A project folder (copy of the base) that holds the pipeline log. */
function mapDir(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-chkmap-")));
  made.push(d);
  cpSync(base, d, { recursive: true });
  return d;
}
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Runs the check, records it, and returns the folded step and its detail text. */
async function runAndRecord(tree: string, name: string, opts: Record<string, unknown> = {}) {
  const dir = mapDir();
  const log = openPipelineLog(dir);
  const outcome = await runCheck({ target: name, tree, ...opts });
  recordCheck(log, { run: "r1", stepId: `s-${name}` }, outcome);
  const fold = log.read();
  const step = fold.steps.find((s) => s.stepId === `s-${name}`) as Record<string, any>;
  const detail = step ? readFileSync(join(dir, step.detail), "utf8") : "";
  return { outcome, step, detail, fold };
}

describe("11.1 flaky", () => {
  test("fails once, passes on rerun: two runs, exit 0, cause flaky, detail file", async () => {
    const tree = target(
      "unit:\n\t@echo run >> runs.txt; if [ $$(wc -l < runs.txt) -lt 2 ]; then echo first-fail; exit 1; fi; echo second-pass\n",
    );
    const { outcome, step, detail } = await runAndRecord(tree, "unit");
    expect(readFileSync(join(tree, "runs.txt"), "utf8").trim().split("\n")).toHaveLength(2);
    expect(outcome.attempts).toBe(2);
    expect(step).toBeDefined();
    expect(step.result).toBe("green");
    expect(step.exitCode).toBe(0);
    expect(step.cause).toBe("flaky");
    expect(step.wallMs).toBeGreaterThanOrEqual(0);
    expect(step.step).toContain("unit");
    expect(detail).toContain("first-fail");
    expect(detail).toContain("second-pass");
  });
});

describe("11.2 undefined target", () => {
  test("runs once, non-zero exit, cause infra, detail names the missing target", async () => {
    const tree = target("unit:\n\t@true\n");
    const { outcome, step, detail } = await runAndRecord(tree, "coverage");
    expect(outcome.attempts).toBe(1);
    expect(step.result).toBe("red");
    expect(step.exitCode).not.toBe(0);
    expect(step.exitCode).not.toBeNull();
    expect(step.cause).toBe("infra");
    expect(step.wallMs).toBeGreaterThanOrEqual(0);
    expect(detail).toMatch(/No rule to make target.*coverage/);
    expect((detail.match(/=== attempt/g) ?? []).length).toBe(1);
  });
});

describe("11.3 no project setting, no leftover process", () => {
  const prev = process.env.WERK_HELDOUT_SETTING;
  test("the check sees no WERK_ setting and its background process is gone", async () => {
    process.env.WERK_HELDOUT_SETTING = "secret-value";
    try {
      const tree = target("e2e:\n\t@sleep 300 & echo $$! > bgpid; env | sort\n");
      const { step, detail } = await runAndRecord(tree, "e2e");
      expect(step.result).toBe("green");
      expect(detail).not.toMatch(/^WERK_/m);
      expect(detail).not.toContain("secret-value");
      const pid = Number(readFileSync(join(tree, "bgpid"), "utf8").trim());
      expect(pid).toBeGreaterThan(1);
      await Bun.sleep(100);
      expect(alive(pid)).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.WERK_HELDOUT_SETTING;
      else process.env.WERK_HELDOUT_SETTING = prev;
    }
  });
  test("a check that ends by timeout leaves no process of its group running", async () => {
    const tree = target("e2e:\n\t@sleep 300 & echo $$! > bgpid; sleep 300\n");
    const outcome = await runCheck({ target: "e2e", tree, timeoutMs: 700 });
    expect(outcome.result).toBe("red");
    const pid = Number(readFileSync(join(tree, "bgpid"), "utf8").trim());
    await Bun.sleep(100);
    expect(alive(pid)).toBe(false);
  });
});

describe("11.4 ports (check side only)", () => {
  test("two trees get disjoint 100-port ranges the checks print; a freed range is reused", async () => {
    const pool = createPortPool();
    const mk = () => target("p:\n\t@echo RANGE=$$WERK_PORT_FIRST-$$WERK_PORT_LAST\n");
    const [a, b] = [mk(), mk()];
    const print = async (tree: string) => {
      const r = pool.allocate(tree);
      const o = await runCheck({ target: "p", tree, ports: r });
      const m = /RANGE=(\d+)-(\d+)/.exec(o.output);
      return { given: r, printed: [Number(m?.[1]), Number(m?.[2])] };
    };
    const ra = await print(a);
    const rb = await print(b);
    expect(ra.printed).toEqual([ra.given.first, ra.given.last]);
    expect(ra.given.last - ra.given.first + 1).toBe(100);
    expect(rb.given.last - rb.given.first + 1).toBe(100);
    expect(ra.given.last < rb.given.first || rb.given.last < ra.given.first).toBe(true);
    pool.release(a);
    const c = mk();
    const rc = await print(c);
    expect(rc.given).toEqual(ra.given);
    expect(pool.allocate(b)).toEqual(rb.given);
  });
});

describe("11.5 production roles (check side only)", () => {
  test("a lint that always fails is red after a rerun with no flaky cause", async () => {
    const tree = target("lint:\n\t@echo lintfail >> n.txt; exit 1\n");
    const { step } = await runAndRecord(tree, "lint");
    expect(readFileSync(join(tree, "n.txt"), "utf8").trim().split("\n")).toHaveLength(2);
    expect(step.result).toBe("red");
    expect(step.exitCode).not.toBe(0);
    expect(step.cause).not.toBe("flaky");
    expect(PRODUCTION_CHECKS).toEqual(["test", "test-coverage", "typecheck", "lint", "e2e"]);
  });
});
