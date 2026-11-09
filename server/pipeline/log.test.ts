import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPipelineLog, PipelineWriteRefused } from "./log";

const cost = { usd: 1, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } };
const started = { type: "step_started", run: "r1", stepId: "s1", step: "check", at: "t0" };
const ended = {
  type: "step_ended",
  run: "r1",
  stepId: "s1",
  at: "t1",
  wallMs: 5,
  cost,
  result: "green",
};

let repo: string;
let dir: string;
const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: repo });
const ignored = (path: string) => git("check-ignore", "-q", path).exitCode === 0;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "werk-plog-"));
  dir = join(repo, ".werk");
  mkdirSync(dir);
  git("init", "--quiet");
  // The ignore file that a new map starts with.
  writeFileSync(join(dir, ".gitignore"), "*\n!.gitignore\n!log.jsonl\n");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("pipeline log files", () => {
  test("a write appends lines, and the original lines stay after a correction", () => {
    const log = openPipelineLog(dir);
    log.write([started, ended]);
    log.write([{ type: "cost_corrected", run: "r1", stepId: "s1", cost: { ...cost, usd: 9 } }]);
    const lines = readFileSync(log.path, "utf8").trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"usd":1');
    expect(log.read().steps[0]?.cost?.usd).toBe(9);
  });

  test("a refused write appends nothing and writes no ignore rules", () => {
    const log = openPipelineLog(dir);
    expect(() => log.write([ended])).toThrow(PipelineWriteRefused);
    expect(log.read().steps).toEqual([]);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).not.toContain("transcripts");
  });

  test("an empty write does nothing", () => {
    const log = openPipelineLog(dir);
    log.write([]);
    expect(log.read().steps).toEqual([]);
  });

  test("after the first write the detail folders are ignored and the log is not", () => {
    const log = openPipelineLog(dir);
    log.write([started]);
    const name = log.writeDetail("transcript", "r1.jsonl", "talk");
    const check = log.writeDetail("check", "r1.txt", "out");
    expect(readFileSync(join(dir, name), "utf8")).toBe("talk");
    expect(name).toBe(join("transcripts", "r1.jsonl"));
    expect(ignored(join(dir, name))).toBe(true);
    expect(ignored(join(dir, check))).toBe(true);
    expect(ignored(log.path)).toBe(false);
    const before = readFileSync(join(dir, ".gitignore"), "utf8");
    log.write([ended]);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe(before);
  });

  test("the rules are added to a project whose ignore file is missing or has no final newline", () => {
    rmSync(join(dir, ".gitignore"));
    openPipelineLog(dir).write([started]);
    expect(ignored(join(dir, "transcripts", "x"))).toBe(true);
    writeFileSync(join(dir, ".gitignore"), "foo");
    openPipelineLog(dir).write([ended]);
    expect(readFileSync(join(dir, ".gitignore"), "utf8").startsWith("foo\n!pipeline.jsonl")).toBe(
      true,
    );
  });
});
