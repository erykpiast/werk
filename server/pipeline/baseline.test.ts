// The named behaviours of the base run: one run per commit and check inside ten minutes, one
// main-line entry per commit and check, and no base run for a missing main line.
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASELINE_TTL_MS, type BaselineCache, baseResult } from "./baseline";
import { openPipelineLog } from "./log";

const ID = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
const git = (cwd: string, ...args: string[]) => {
  const run = Bun.spawnSync(["git", ...ID, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
};

let dir: string;
let target: string;
let counter: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-baseline-"));
  target = join(dir, "repo");
  counter = join(dir, "runs");
  Bun.spawnSync(["mkdir", target]);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(
    join(target, "Makefile"),
    `t:\n\t@echo run >> ${counter}\n\t@echo '(fail) slow one [1ms]'; exit 1\n`,
  );
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const runs = () =>
  existsSync(counter) ? readFileSync(counter, "utf8").split("\n").filter(Boolean).length : 0;

test("two builds on one commit within ten minutes run the base check once", async () => {
  const cache: BaselineCache = new Map();
  const log = openPipelineLog(join(dir, "map"));
  const request = { target, check: "t", log, cache, now: () => 1000 };
  const [one, two] = await Promise.all([baseResult(request), baseResult(request)]);
  expect(one?.result).toBe("red");
  expect(two).toBe(one);
  await baseResult({ ...request, now: () => 1000 + BASELINE_TTL_MS - 1 });
  // A red check runs twice on its own (the rerun), so one base run is two make calls.
  expect(runs()).toBe(2);
});

test("the pipeline log holds one main-line entry per commit and check, also after the cache expires", async () => {
  const cache: BaselineCache = new Map();
  const log = openPipelineLog(join(dir, "map"));
  const request = { target, check: "t", log, cache };
  await baseResult({ ...request, now: () => 0 });
  await baseResult({ ...request, now: () => BASELINE_TTL_MS + 1 });
  const steps = log.read().steps.filter((s) => s.step.startsWith("main-line check"));
  expect(steps).toHaveLength(1);
  expect(steps[0]).toMatchObject({ step: "main-line check t", result: "red", gate: "t" });
  expect(runs()).toBe(4);
});

test("a new commit on the main line is a new base", async () => {
  const cache: BaselineCache = new Map();
  const log = openPipelineLog(join(dir, "map"));
  await baseResult({ target, check: "t", log, cache });
  appendFileSync(join(target, "Makefile"), "\n");
  git(target, "commit", "--quiet", "-am", "next");
  await baseResult({ target, check: "t", log, cache });
  expect(log.read().steps.filter((s) => s.step.startsWith("main-line check"))).toHaveLength(2);
});

test("a target with no main line has no base result", async () => {
  const empty = join(dir, "empty");
  Bun.spawnSync(["mkdir", empty]);
  git(empty, "init", "--quiet", "-b", "main");
  const log = openPipelineLog(join(dir, "map"));
  expect(await baseResult({ target: empty, check: "t", log, cache: new Map() })).toBeUndefined();
});
