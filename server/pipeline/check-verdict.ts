// The pure parts of a check run: the environment a check gets, and what one attempt means.
// See #build-check-env and #ms-fail-cause.
import { type PortRange, portEnv } from "./ports";

/** The cause of a green check whose first run was red. */
export const CAUSE_FLAKY = "flaky";
/** The cause of a check that could not judge the code. */
/** The cause of a red check whose red tests are all red on the base commit too. */
export const CAUSE_BASELINE = "baseline";
export const CAUSE_INFRA = "infra";
/** The cause of a red check that nothing has classified yet: the failure record sets it later. */
export const CAUSE_UNCLASSIFIED = "unclassified";

export type Env = Record<string, string | undefined>;

/** Every setting that names a project starts with this prefix. See #how-env-prefix. */
const PROJECT_PREFIX = "WERK_";

/** The environment of a check: no setting that names a project, and the tree's ports when it has any. */
export function checkEnv(env: Env, ports?: PortRange): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || name.startsWith(PROJECT_PREFIX)) continue;
    clean[name] = value;
  }
  return ports ? { ...clean, ...portEnv(ports) } : clean;
}

export type Attempt = {
  /** Null when the process ended on a signal or never started. */
  exitCode: number | null;
  signal?: string | null;
  timedOut: boolean;
  /** Set when the process could not start, for example because make is missing. */
  startError?: string;
  output: string;
};

export type Judgement = { result: "green" } | { result: "red"; infra: boolean };

/** Make's own wording for a target it cannot run, a missing makefile, or a tool the recipe lacks. */
const BROKEN_CHECK = [
  /No rule to make target/,
  /No targets specified and no makefile found/,
  /\*\*\* \[[^\]]*\] Error 12[67]\b/,
  /^make: [^*\n][^\n]*: No such file or directory$/m,
];

/** Reads one attempt. A check that could not judge the code is infrastructure, not red code. */
export function judgeAttempt(attempt: Attempt): Judgement {
  if (attempt.startError !== undefined || attempt.timedOut) return { result: "red", infra: true };
  if (attempt.exitCode === 0) return { result: "green" };
  if (attempt.exitCode === null) return { result: "red", infra: true };
  return { result: "red", infra: BROKEN_CHECK.some((pattern) => pattern.test(attempt.output)) };
}

export type Verdict = {
  result: "green" | "red";
  /** Absent on a plain green and on a red that no one classified as flaky or infrastructure. */
  cause?: typeof CAUSE_FLAKY | typeof CAUSE_INFRA | typeof CAUSE_BASELINE;
};

/**
 * The verdict of a check from its first attempt and, when one was needed, its rerun.
 * `rerun` is called only for a red first attempt that is not infrastructure.
 */
export async function decide(
  first: Attempt,
  rerun: () => Promise<Attempt>,
): Promise<{ verdict: Verdict; attempts: Attempt[] }> {
  const one = judgeAttempt(first);
  if (one.result === "green") return { verdict: { result: "green" }, attempts: [first] };
  if (one.infra) return { verdict: { result: "red", cause: CAUSE_INFRA }, attempts: [first] };
  const second = await rerun();
  const two = judgeAttempt(second);
  const attempts = [first, second];
  if (two.result === "green") return { verdict: { result: "green", cause: CAUSE_FLAKY }, attempts };
  return {
    verdict: two.infra ? { result: "red", cause: CAUSE_INFRA } : { result: "red" },
    attempts,
  };
}
