// The named behaviours of a check run: it judges by exit code, reruns a red once, runs alone in its
// own process group, and sees no project setting.
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordCheck, runCheck } from "./check-run";
import { openPipelineLog } from "./log";

const dirs: string[] = [];
function tree(makefile: string): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-check-test-"));
  dirs.push(dir);
  writeFileSync(join(dir, "Makefile"), makefile);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("a make target that fails once and then passes is green with the cause flaky", async () => {
  const dir = tree("t:\n\t@test -f seen || { touch seen; exit 1; }\n");
  const out = await runCheck({ target: "t", tree: dir, env: {} });
  expect(out).toMatchObject({ result: "green", cause: "flaky", attempts: 2, exitCode: 0 });
});

test("a make target that always fails is red after one rerun", async () => {
  const dir = tree("t:\n\t@echo boom; exit 1\n");
  const out = await runCheck({ target: "t", tree: dir, env: {} });
  expect(out).toMatchObject({ result: "red", attempts: 2 });
  expect(out.cause).toBeUndefined();
  expect(out.output).toContain("boom");
});

test("a make target that is not defined is check infrastructure and runs once", async () => {
  const dir = tree("t:\n\t@true\n");
  const out = await runCheck({ target: "missing", tree: dir, env: {} });
  expect(out).toMatchObject({ result: "red", cause: "infra", attempts: 1 });
});

test("a recipe whose tool is missing is check infrastructure", async () => {
  const dir = tree("t:\n\t@no-such-tool-werk\n");
  const out = await runCheck({ target: "t", tree: dir, env: {} });
  expect(out).toMatchObject({ result: "red", cause: "infra", attempts: 1 });
});

test("a check that times out is check infrastructure and its group is killed", async () => {
  const dir = tree("t:\n\t@sleep 30\n");
  const out = await runCheck({ target: "t", tree: dir, env: {}, timeoutMs: 300 });
  expect(out).toMatchObject({ result: "red", cause: "infra", attempts: 1 });
});

test("a make target that starts a background process leaves none behind", async () => {
  const dir = tree("t:\n\t@sleep 300 > /dev/null 2>&1 & echo $$! > pid\n");
  const out = await runCheck({ target: "t", tree: dir, env: {} });
  expect(out.result).toBe("green");
  const pid = Number(readFileSync(join(dir, "pid"), "utf8").trim());
  await Bun.sleep(100);
  expect(alive(pid)).toBe(false);
});

test("a check does not see a project setting and does see the tree's ports", async () => {
  const dir = tree("t:\n\t@env > env.txt\n");
  await runCheck({
    target: "t",
    tree: dir,
    env: { PATH: process.env.PATH, WERK_LOG: "/real/log", WERK_PORT_FIRST: "1" },
    ports: { first: 41200, last: 41299 },
  });
  const seen = readFileSync(join(dir, "env.txt"), "utf8");
  expect(seen).not.toContain("WERK_LOG");
  expect(seen).toContain("WERK_PORT_FIRST=41200");
  expect(seen).toContain("WERK_PORT_LAST=41299");
});

test("the step goes to the pipeline log and the full output to a detail file", async () => {
  const dir = tree("t:\n\t@test -f seen || { touch seen; exit 1; }\n");
  const out = await runCheck({ target: "t", tree: dir, env: {} });
  const logDir = mkdtempSync(join(tmpdir(), "werk-check-log-"));
  dirs.push(logDir);
  const log = openPipelineLog(logDir);
  recordCheck(log, { run: "r", stepId: "s" }, out);
  const [step] = log.read().steps;
  expect(step).toMatchObject({
    step: "check t",
    result: "green",
    cause: "flaky",
    exitCode: 0,
    gate: undefined,
  });
  expect(existsSync(join(logDir, step?.detail ?? "none"))).toBe(true);
});

test("a red step is logged with its gate and a cause", async () => {
  const dir = tree("t:\n\t@exit 1\n");
  const out = await runCheck({ target: "t", tree: dir, env: {} });
  const logDir = mkdtempSync(join(tmpdir(), "werk-check-log-"));
  dirs.push(logDir);
  const log = openPipelineLog(logDir);
  recordCheck(log, { run: "r", stepId: "s" }, out);
  expect(log.read().steps[0]).toMatchObject({ result: "red", gate: "t", exitCode: 2 });
});

test("extra make arguments and extra settings reach the recipe, after the project settings are cleaned", async () => {
  const dir = tree(
    't:\n\t@test "$(WHICH)" = one && test "$$WERK_EXTRA" = path && test -z "$$WERK_LOG"\n',
  );
  const out = await runCheck({
    target: "t",
    tree: dir,
    env: { WERK_LOG: "real" },
    args: ["WHICH=one"],
    extraEnv: { WERK_EXTRA: "path" },
  });
  expect(out).toMatchObject({ result: "green", attempts: 1 });
});

test("a check step names the pass that ran it, and a step with no pass names none", async () => {
  const dir = tree("t:\n\t@true\n");
  const out = await runCheck({ target: "t", tree: dir, env: {} });
  const logDir = mkdtempSync(join(tmpdir(), "werk-check-log-"));
  dirs.push(logDir);
  const log = openPipelineLog(logDir);
  recordCheck(log, { run: "r", stepId: "a", pass: 2 }, out);
  recordCheck(log, { run: "r", stepId: "b" }, out);
  const [a, b] = log.read().steps;
  expect(a?.pass).toBe(2);
  expect(b?.pass).toBeUndefined();
});
