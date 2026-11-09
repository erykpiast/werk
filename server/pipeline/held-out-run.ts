// Runs the held-out steps of a ticket on a candidate commit: a temporary worktree, one install, a binder
// for the steps that have no kept test, then every bound test through the check runner.
// See #val-heldout, #val-heldout-binder, #val-heldout-bind-new, #val-heldout-notrun,
// #val-heldout-unbuilt, #val-heldout-install, #val-heldout-worktree-life and #val-heldout-base-env.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAgent } from "../agent/runner";
import { type CheckOptions, type CheckOutcome, recordCheck, runCheck } from "./check-run";
import { runGit } from "./git";
import {
  BASE_ENV,
  type BinderEntry,
  type BinderState,
  binderPrompt,
  binderTimeoutMs,
  changedOutside,
  HELD_OUT_FOLDER,
  judgeStep,
  parseReport,
  SETUP_SCRIPT,
  type StepEnd,
  TREE_ENV,
  testFileOf,
} from "./held-out";
import { ensureInstalled, type InstallExec, runBunInstall } from "./held-out-install";
import { openPipelineLog } from "./log";
import { type PortPool, portEnv, treePorts } from "./ports";
import type { Step } from "./steps";
import { openDetachedWorktree, removeWorktree } from "./worktree";

/** The folder of the kept tests, one folder per ticket, in the map folder beside the logs. */
export const KEPT_FOLDER = "held-out-tests";
/** The store of installed dependencies, shared by the runs of one map folder. */
export const DEPS_FOLDER = "held-out-deps";

export function keptDir(mapDir: string, ticketId: string): string {
  return join(mapDir, KEPT_FOLDER, ticketId.replace(/[^A-Za-z0-9]+/g, "-"));
}

export type HeldOutRequest = {
  /** The target repository. */
  target: string;
  /** The candidate commit. */
  commit: string;
  ticketId: string;
  steps: Step[];
  mapDir: string;
  run: string;
  /** The ticket that owns a capability and is not merged yet, or undefined when none does. */
  unmergedOwner?: (capability: string) => string | undefined;
  baseEnv?: Record<string, string | undefined>;
  /** Overrides the binder's time limit. Default: grows with the number of steps it binds. */
  binderTimeoutMs?: number;
  pool?: PortPool;
  install?: InstallExec;
  check?: (options: CheckOptions) => Promise<CheckOutcome>;
};

export type HeldOutResult = {
  steps: StepEnd[];
  /** The steps that a binder session bound in this run. */
  bound: string[];
};

const keptFiles = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir) : []);

const allNotRun = (steps: Step[], reason: string): HeldOutResult => ({
  steps: steps.map((step) =>
    judgeStep({ step, tested: false, binder: { kind: "not-started", reason } }),
  ),
  bound: [],
});

/** The reply text of a finished session, read from its result line. */
function replyOf(lines: string[]): string | undefined {
  let reply: string | undefined;
  for (const line of lines) {
    try {
      const event = JSON.parse(line) as { type?: string; result?: unknown };
      if (event.type === "result" && typeof event.result === "string") reply = event.result;
    } catch {}
  }
  return reply;
}

type Binding = { state: BinderState; entries: BinderEntry[] };

/** One binder session in the checkout. It is judged after it ends: by its limit, its exit and the files it changed. */
async function bind(
  request: HeldOutRequest,
  tree: string,
  env: Record<string, string | undefined>,
  unbound: Step[],
  hasSetup: boolean,
): Promise<Binding> {
  const lines: string[] = [];
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: Awaited<ReturnType<typeof runAgent>>;
  try {
    result = await runAgent({
      role: "binder",
      cwd: tree,
      prompt: binderPrompt({ steps: unbound, hasSetup }),
      run: request.run,
      mapDir: request.mapDir,
      baseEnv: env,
      onLine: (line) => lines.push(line),
      onStart(agent) {
        timer = setTimeout(() => {
          timedOut = true;
          agent.stop();
        }, request.binderTimeoutMs ?? binderTimeoutMs(unbound.length));
      },
    });
  } catch {
    return { state: { kind: "failed" }, entries: [] };
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (timedOut || result.cancelled) return { state: { kind: "timed-out" }, entries: [] };
  const reply = replyOf(lines);
  if (result.exit.code !== 0 && reply === undefined)
    return { state: { kind: "failed" }, entries: [] };
  const status = await runGit(["status", "--porcelain=v1", "-z", "--untracked-files=all"], {
    cwd: tree,
  });
  if (!status.ok) return { state: { kind: "failed" }, entries: [] };
  const outside = changedOutside(status.stdout);
  if (outside.length > 0) return { state: { kind: "voided", paths: outside }, entries: [] };
  const entries = parseReport(reply);
  if (entries === undefined) return { state: { kind: "failed" }, entries: [] };
  return { state: { kind: "ok" }, entries };
}

/** Runs the kept setup script once into an empty base folder. Returns the failure text, or undefined. */
async function runSetup(
  tree: string,
  base: string,
  env: Record<string, string | undefined>,
): Promise<string | undefined> {
  if (!existsSync(join(tree, HELD_OUT_FOLDER, SETUP_SCRIPT))) return undefined;
  rmSync(base, { recursive: true, force: true });
  mkdirSync(base, { recursive: true });
  const proc = Bun.spawn(["sh", join(tree, HELD_OUT_FOLDER, SETUP_SCRIPT)], {
    cwd: tree,
    env: { ...env, [BASE_ENV]: base, [TREE_ENV]: tree } as Record<string, string>,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return code === 0 ? undefined : `the setup script exited ${code}: ${out}${err}`.trim();
}

export async function runHeldOut(request: HeldOutRequest): Promise<HeldOutResult> {
  if (request.steps.length === 0) return { steps: [], bound: [] };
  const opened = await openDetachedWorktree(request.target, request.commit);
  if (!opened.ok) return allNotRun(request.steps, opened.reason);
  const { worktree } = opened;
  const pool = request.pool ?? treePorts;
  const ports = pool.allocate(worktree.path);
  const base = mkdtempSync(join(tmpdir(), "werk-heldout-base-"));
  try {
    const installed = await ensureInstalled(
      worktree.path,
      join(request.mapDir, DEPS_FOLDER),
      request.install ?? runBunInstall,
    );
    if (!installed.ok)
      return allNotRun(request.steps, `the install failed: ${installed.output.trim()}`);

    const kept = keptDir(request.mapDir, request.ticketId);
    const folder = join(worktree.path, HELD_OUT_FOLDER);
    if (existsSync(kept)) cpSync(kept, folder, { recursive: true });
    const has = (step: Step) => existsSync(join(folder, testFileOf(step.id)));
    const unbound = request.steps.filter((step) => step.notRun === undefined && !has(step));

    const env: Record<string, string | undefined> = {
      ...(request.baseEnv ?? process.env),
      ...portEnv(ports),
      [BASE_ENV]: base,
    };
    let binding: Binding = { state: { kind: "ok" }, entries: [] };
    const bound: string[] = [];
    if (unbound.length > 0) {
      const before = new Set(keptFiles(folder));
      binding = await bind(
        request,
        worktree.path,
        env,
        unbound,
        existsSync(join(folder, SETUP_SCRIPT)),
      );
      if (binding.state.kind === "ok") {
        mkdirSync(kept, { recursive: true });
        for (const step of unbound) {
          const name = testFileOf(step.id);
          const entry = binding.entries.find((candidate) => candidate.step === step.id);
          if (!has(step)) continue;
          // A step the binder could not bind keeps no test, whatever file it left.
          if (entry !== undefined && entry.status !== "bound") {
            rmSync(join(folder, name), { force: true });
            continue;
          }
          cpSync(join(folder, name), join(kept, name));
          bound.push(step.id);
        }
        if (existsSync(join(folder, SETUP_SCRIPT)))
          cpSync(join(folder, SETUP_SCRIPT), join(kept, SETUP_SCRIPT));
      } else {
        // A failed, timed-out or voided binder leaves nothing of its folder behind.
        for (const name of keptFiles(folder)) {
          if (!before.has(name)) rmSync(join(folder, name), { recursive: true, force: true });
        }
      }
    }

    const tests = request.steps.filter((step) => step.notRun === undefined && has(step));
    const setupFailure = tests.length > 0 ? await runSetup(worktree.path, base, env) : undefined;
    const check = request.check ?? runCheck;
    const stamp = `${request.commit.slice(0, 7)}-${Date.now().toString(36)}`;
    const log = openPipelineLog(request.mapDir);
    const ran = new Map<string, { test: "green" | "red" | "not-run"; reason?: string }>();
    for (const step of tests) {
      if (setupFailure !== undefined) {
        ran.set(step.id, { test: "not-run", reason: `binder error: ${setupFailure}` });
        continue;
      }
      const outcome = await check({
        target: "e2e",
        tree: worktree.path,
        args: [`E2E_ARGS=${HELD_OUT_FOLDER}/${testFileOf(step.id)}`],
        ports,
        extraEnv: { [BASE_ENV]: base, [TREE_ENV]: worktree.path },
      });
      recordCheck(
        log,
        { run: request.run, stepId: `${request.run}-heldout-${stamp}-${step.id}` },
        outcome,
      );
      ran.set(
        step.id,
        outcome.result === "green"
          ? { test: "green" }
          : outcome.cause === "infra"
            ? { test: "not-run", reason: "the check could not run the bound test" }
            : { test: "red" },
      );
    }

    return {
      steps: request.steps.map((step) => {
        const entry = binding.entries.find((candidate) => candidate.step === step.id);
        const end = ran.get(step.id);
        return judgeStep({
          step,
          tested: end !== undefined,
          ...(end ? { test: end.test, ...(end.reason ? { testReason: end.reason } : {}) } : {}),
          binder: binding.state,
          ...(entry ? { entry } : {}),
          ...(entry?.capability !== undefined &&
          request.unmergedOwner?.(entry.capability) !== undefined
            ? { owner: request.unmergedOwner(entry.capability) as string }
            : {}),
        });
      }),
      bound,
    };
  } finally {
    pool.release(worktree.path);
    rmSync(base, { recursive: true, force: true });
    await removeWorktree(worktree);
  }
}
