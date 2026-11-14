import { describe, expect, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPipelineLog } from "../server/pipeline/log";

const base = process.env.WERK_BASE as string;

function copyBase(): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-pipe-"));
  cpSync(base, dir, { recursive: true });
  return dir;
}
const git = (cwd: string, ...a: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd });
const tokens = { input: 10, output: 5, cacheRead: 3, cacheWrite: 2 };
const started = (stepId: string, step = "builder pass") => ({
  type: "step_started",
  run: "run-1",
  stepId,
  step,
  at: "2026-01-01T00:00:00Z",
});
const ended = (stepId: string, usd: number, extra: Record<string, unknown> = {}) => ({
  type: "step_ended",
  run: "run-1",
  stepId,
  at: "2026-01-01T00:00:10Z",
  wallMs: 10000,
  cost: { usd, tokens },
  result: "green",
  ...extra,
});

describe("07.2 red step and orphan ended event", () => {
  test("the red step shows gate and cause; the orphan is set aside with line and reason", () => {
    const dir = copyBase();
    try {
      const log = openPipelineLog(dir);
      log.write([started("s1", "check"), ended("s1", 1, { result: "red", gate: "make test", cause: "own fault" })]);
      appendFileSync(log.path, `${JSON.stringify(ended("ghost", 1))}\n`);
      const fold = openPipelineLog(dir).read();
      expect(fold.steps).toHaveLength(1);
      expect(fold.steps[0]).toMatchObject({ result: "red", gate: "make test", cause: "own fault" });
      expect(fold.setAside).toHaveLength(1);
      expect(fold.setAside[0].line).toBe(3);
      expect(fold.setAside[0].rule.length).toBeGreaterThan(5);
      expect(fold.setAside[0].rule).toContain("no started step");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("07.3 cost correction", () => {
  test("the fold shows 1.50 and the log only grew by the correction line", () => {
    const dir = copyBase();
    try {
      const log = openPipelineLog(dir);
      log.write([started("s1", "agent session"), ended("s1", 2.0)]);
      const before = readFileSync(log.path, "utf8");
      expect(openPipelineLog(dir).read().steps[0].cost?.usd).toBe(2);
      log.write([
        { type: "cost_corrected", run: "run-1", stepId: "s1", cost: { usd: 1.5, tokens } },
      ]);
      const after = readFileSync(log.path, "utf8");
      expect(openPipelineLog(dir).read().steps[0].cost?.usd).toBe(1.5);
      expect(after.startsWith(before)).toBe(true);
      expect(before).toContain('"usd":2');
      expect(after.slice(before.length).trim().split("\n")).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("07.4 first write and git ignore", () => {
  test("git tracks the log, ignores transcripts and checks, ended event names the detail", () => {
    const dir = copyBase();
    try {
      const log = openPipelineLog(dir);
      const transcript = log.writeDetail("transcript", "s1.jsonl", "talk\n");
      const check = log.writeDetail("check", "s2.txt", "output\n");
      log.write([
        started("s1"),
        ended("s1", 1, { detail: transcript }),
        started("s2", "check"),
        ended("s2", 0, { detail: check }),
      ]);
      expect(existsSync(join(dir, transcript))).toBe(true);
      expect(existsSync(join(dir, check))).toBe(true);
      git(dir, "add", "-A");
      const status = git(dir, "status", "--porcelain", "-uall").stdout.toString();
      expect(status).toContain("pipeline.jsonl");
      expect(status).not.toContain("s1.jsonl");
      expect(status).not.toContain("s2.txt");
      const steps = openPipelineLog(dir).read().steps;
      expect(steps[0].detail).toBe(transcript);
      expect(steps[1].detail).toBe(check);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
