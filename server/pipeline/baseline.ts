// Runs a check on the base commit, in a worktree and a port range of its own, and shares the result
// between builds for ten minutes. See #build-baseline.

import type { BaseResult } from "./baseline-compare";
import { runCheck } from "./check-run";
import { CAUSE_INFRA } from "./check-verdict";
import { readMainLine } from "./git";
import type { PipelineLog } from "./log";
import { treePorts } from "./ports";
import { openDetachedWorktree, removeWorktree } from "./worktree";

export const BASELINE_TTL_MS = 10 * 60 * 1000;

export type BaseOutcome = BaseResult & { commit: string; infra: boolean };

/** The base results by commit and check. The promise is kept, so builds that ask together share one run. */
export type BaselineCache = Map<string, { at: number; outcome: Promise<BaseOutcome | undefined> }>;

/** The cache of the running process: every build in it shares this one. */
export const baselineCache: BaselineCache = new Map();

const NO_COST = { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

/** The base commit: the main line's tip of the target. */
async function baseCommit(target: string): Promise<string | undefined> {
  const main = await readMainLine({ cwd: target });
  return main.kind === "found" ? main.sha : undefined;
}

/** Writes one main-line check to the pipeline log, unless the log holds one for this commit and check. */
function recordMainCheck(log: PipelineLog, commit: string, check: string, base: BaseOutcome): void {
  const run = `main-${commit}`;
  const stepId = `main-${check}`;
  if (log.read().steps.some((s) => s.run === run && s.stepId === stepId)) return;
  const at = new Date().toISOString();
  log.write([
    { type: "step_started", run, stepId, step: `main-line check ${check}`, at },
    {
      type: "step_ended",
      run,
      stepId,
      at,
      wallMs: 0,
      cost: NO_COST,
      result: base.result,
      ...(base.result === "red"
        ? { gate: check, cause: base.infra ? CAUSE_INFRA : "unclassified" }
        : {}),
    },
  ]);
}

export type BaselineRequest = {
  target: string;
  check: string;
  log: PipelineLog;
  cache?: BaselineCache;
  now?: () => number;
};

/**
 * The check's result on the base commit, from the cache when it is under ten minutes old. Undefined
 * when the base commit cannot be read or its worktree cannot be made.
 */
export async function baseResult(request: BaselineRequest): Promise<BaseOutcome | undefined> {
  const cache = request.cache ?? baselineCache;
  const now = request.now ?? Date.now;
  const commit = await baseCommit(request.target);
  if (commit === undefined) return undefined;
  const key = `${commit}\n${request.check}`;
  const held = cache.get(key);
  if (held && now() - held.at < BASELINE_TTL_MS) return held.outcome;
  const outcome = (async (): Promise<BaseOutcome | undefined> => {
    const opened = await openDetachedWorktree(request.target, commit);
    if (!opened.ok) return undefined;
    const { worktree } = opened;
    try {
      const ports = treePorts.allocate(worktree.path);
      const run = await runCheck({ target: request.check, tree: worktree.path, ports });
      const base = {
        result: run.result,
        output: run.output,
        commit,
        infra: run.cause === CAUSE_INFRA,
      };
      recordMainCheck(request.log, commit, request.check, base);
      return base;
    } finally {
      treePorts.release(worktree.path);
      await removeWorktree(worktree);
    }
  })();
  cache.set(key, { at: now(), outcome });
  // A failed base run must not be served again.
  void outcome.then(
    (value) => value === undefined && cache.delete(key),
    () => cache.delete(key),
  );
  return outcome;
}
