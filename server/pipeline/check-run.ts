// Runs one check, a make target of the target repository, in a given tree. See #pipe-check-make,
// #build-check-env, #build-check-reap and #ms-fail-cause.
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Attempt,
  CAUSE_UNCLASSIFIED,
  checkEnv,
  decide,
  type Env,
  type Verdict,
} from "./check-verdict";
import type { PipelineLog } from "./log";
import type { PortRange } from "./ports";

/** The production roles, each bound to the make target that answers it. See #pipe-rubric-checks. */
export const PRODUCTION_CHECKS = ["test", "test-coverage", "typecheck", "lint", "e2e"] as const;

export const CHECK_TIMEOUT_MS = 15 * 60 * 1000;

export type CheckOptions = {
  /** The make target. */
  target: string;
  /** The tree to run in. */
  tree: string;
  /** The tree's range of ports, passed on in the environment. */
  ports?: PortRange;
  /** The environment to clean; the process environment when absent. */
  env?: Env;
  timeoutMs?: number;
  /** Extra make arguments, such as a variable that names the one test to run. */
  args?: string[];
  /** Settings added after the environment is cleaned, for a check that needs a path from its caller. */
  extraEnv?: Record<string, string>;
};

export type CheckOutcome = Verdict & {
  target: string;
  exitCode: number | null;
  wallMs: number;
  attempts: number;
  /** The output of every attempt, in order. */
  output: string;
};

/** Kills every process left in the group. A group that is already empty is not an error. */
function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // ESRCH: nothing is left.
  }
}

/** One attempt in a process group of its own. The group is killed when the attempt ends, for any reason. */
async function attemptOnce(options: CheckOptions): Promise<Attempt> {
  const dir = mkdtempSync(join(tmpdir(), "werk-check-"));
  const file = join(dir, "output");
  // The output goes to a file, so a process that outlives make and holds the stream cannot hold us.
  const fd = openSync(file, "w");
  let pid: number | undefined;
  let timedOut = false;
  try {
    const proc = Bun.spawn(["make", options.target, ...(options.args ?? [])], {
      cwd: options.tree,
      env: { ...checkEnv(options.env ?? process.env, options.ports), ...options.extraEnv },
      stdin: "ignore",
      stdout: fd,
      stderr: fd,
      detached: true,
    });
    pid = proc.pid;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(proc.pid);
    }, options.timeoutMs ?? CHECK_TIMEOUT_MS);
    const exitCode = await proc.exited;
    clearTimeout(timer);
    killGroup(proc.pid);
    return {
      exitCode: proc.signalCode ? null : exitCode,
      signal: proc.signalCode === null ? null : String(proc.signalCode),
      timedOut,
      output: readFileSync(file, "utf8"),
    };
  } catch (error) {
    if (pid !== undefined) killGroup(pid);
    const code = (error as { code?: string }).code ?? "UNKNOWN";
    return {
      exitCode: null,
      timedOut,
      startError: code,
      output: `${readFileSync(file, "utf8")}${String(error)}\n`,
    };
  } finally {
    closeSync(fd);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Runs the check; a red that is not infrastructure runs once more on the same commit. */
export async function runCheck(options: CheckOptions): Promise<CheckOutcome> {
  const started = Date.now();
  const first = await attemptOnce(options);
  const { verdict, attempts } = await decide(first, () => attemptOnce(options));
  const last = attempts[attempts.length - 1] as Attempt;
  const output = attempts
    .map(
      (attempt, index) =>
        `=== attempt ${index + 1} of make ${options.target} ===\n${attempt.output}`,
    )
    .join("\n");
  return {
    ...verdict,
    target: options.target,
    exitCode: last.exitCode,
    wallMs: Date.now() - started,
    attempts: attempts.length,
    output,
  };
}

const NO_COST = { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

/** Writes the check's step to the pipeline log and its full output to a detail file beside it. */
export function recordCheck(
  log: PipelineLog,
  ids: { run: string; stepId: string; pass?: number },
  outcome: CheckOutcome,
  now: () => Date = () => new Date(),
): void {
  const ended = now();
  const detail = log.writeDetail("check", `${ids.run}-${ids.stepId}.log`, outcome.output);
  const base = { run: ids.run, stepId: ids.stepId };
  log.write([
    {
      type: "step_started",
      ...base,
      step: `check ${outcome.target}`,
      ...(ids.pass === undefined ? {} : { pass: ids.pass }),
      at: new Date(ended.getTime() - outcome.wallMs).toISOString(),
    },
    {
      type: "step_ended",
      ...base,
      at: ended.toISOString(),
      wallMs: outcome.wallMs,
      cost: NO_COST,
      result: outcome.result,
      exitCode: outcome.exitCode,
      ...(outcome.result === "red"
        ? { gate: outcome.target, cause: outcome.cause ?? CAUSE_UNCLASSIFIED }
        : outcome.cause
          ? { cause: outcome.cause }
          : {}),
      detail,
    },
  ]);
}
