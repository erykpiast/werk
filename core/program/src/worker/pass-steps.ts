import type { Decision, Grade } from '@werk/board'
import {
  createStepRegistry,
  type ConnectionState,
  failureText,
  type HeldStep,
  maskedByBase,
  type PortRange,
  redTests,
  showsExhaustion,
  type StepResult,
  testId,
} from '@werk/build'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import type { RunBrief } from '@werk/wire'
import type { OverseerInput } from './agent.ts'
import type { Baseline } from './baseline.ts'
import { runCheck } from './checks.ts'
import type { Client } from './client.ts'

/** The held-out steps of a ticket: where its files are kept, and the steps that the step author wrote, which a pass waits for (#val-heldout-steps). */
export interface HeldHandle {
  /** The map's folder, which holds the steps and the kept tests outside every worktree. */
  root: string
  word: string
  steps(): Promise<HeldStep[]>
}

/** What a step of a pass is given: the folder of the ticket's worktree, its checks, and the pipeline step that holds the pass. */
export interface PassContext {
  client: Client
  runner: Runner
  cwd: string
  /** The make targets that decide the ticket. */
  checks: string[]
  /** The id of the pass's step in the pipeline log. */
  step: string
  signal: AbortSignal
  /** The port range of the pass's tree, which every check takes its ports from. */
  range: PortRange
  harness: Harness
  /** The target repository and its main line, which the grader's diff is taken against. */
  repo: string
  main: string
  /** The ticket and the pass, as the board names them. */
  ticket: string
  pass: number
  /** The brief of the ticket: its words and the cards that the grader judges the diff against. */
  brief: RunBrief
  /** The environment that a judge session starts from, and the path that its session log starts with (the log adds a suffix for each session). */
  env: Record<string, string>
  logBase: string
  /** The ticket's ledger of grades: the grade that the next grade starts from. The grader step reads it and replaces it. */
  ledger: { grade?: Grade }
  /** The reviews of this build so far, and the blocking findings of the last one, which are advice once the limit is spent (#pipe-review-limit). */
  reviews: { done: number; advice: string }
  /** The overseer that watches each judge session of the pass (#build-overseer). */
  overseer: OverseerInput
  /** The folder of this pass's screenshots, outside the worktree and empty when the pass starts (#pipe-visual-shots). */
  shots: string
  /** The connection status as it reads now: a model session that ends while it says down is offline (#build-offline-class). */
  connection(): ConnectionState
  /** The checks on the base commit (#build-baseline). */
  baseline: Baseline
  /** What the checks of the pass leave on its record: the checks that were red and then green, and the red tests that the base commit masked. */
  record: {
    flaky: string[]
    masked: { check: string; tests: string[] }[]
    deferred: { item: string; gap: string }[]
    /** Set when the arbiter could not rank the options of a question: the build ends on it and the run parks the ticket (#build-arbiter). */
    blocked?: { question: string; why: string }
    /** The questions that the arbiter gave no readable answer to: the next pass is a decision pass (#build-missing-decision). */
    unanswered?: string[]
  }
  /** True when a pass that fails on its own code would use up the retry cap: small grader gaps do not fail such a pass (#build-grade-defer). */
  lastCounted: boolean
  /** The ticket's held-out steps (#val-heldout-own). */
  held: HeldHandle
  /** The decisions that the builders of the run recorded: the grader holds the diff to each as if it were a decided card (#build-agent-decisions). */
  decisions?: Decision[]
}

/** The steps of a pass, by rank. The grader registers here (#pipe-grader), then the review and the visual judge (#pipe-review, #pipe-visual-review), and each runs only when every step before it is green (#build-ticket). */
export const passSteps = createStepRegistry<PassContext>()

/**
 * The checks: each make target the ticket lists, run by the loop. The exit codes are the verdict.
 * A red check that could not run is check infrastructure and runs no more. Any other red check runs once more on the same commit: green gives the cause flaky
 * and the pass goes on (#ms-fail-cause). A check still red runs on the base commit, and when every red test it names is red there too, the check counts as green
 * against the baseline and its masked tests stay on the pass record (#build-baseline).
 */
passSteps.register({
  name: 'check',
  rank: 10,
  async run(context): Promise<StepResult> {
    const { client } = context
    for (const target of context.checks) {
      const step = `${context.step}.check-${target}`
      const extra = { WERK_SHOTS_DIR: context.shots }
      await client.stepStart(step, 'check', `make ${target}`, context.step)
      const run = await runCheck(context.runner, context.cwd, target, context.signal, context.range, extra)
      const ended = (check: typeof run, extraEnd: { cause?: string }) =>
        client.stepEnd(step, {
          wallMs: check.wallMs,
          result: check.code === 0 ? 'green' : 'red',
          ...(check.code === 0 ? {} : { gate: 'check' }),
          ...extraEnd,
          ...(check.code === null ? {} : { exitCode: check.code }),
          detail: { kind: 'check', text: check.output },
        })
      if (run.code === 0) {
        await ended(run, {})
        continue
      }
      const exhausted = showsExhaustion(run.output)
      if (run.couldNotRun || run.aborted) {
        await ended(run, { cause: 'infra' })
        return { result: 'red', failure: failureText(`make ${target}`, run.output), class: 'infra', ids: [`check:${target}`] }
      }

      const rerunStep = `${step}.rerun`
      await client.stepStart(rerunStep, 'check', `make ${target}, once more`, step)
      const again = await runCheck(context.runner, context.cwd, target, context.signal, context.range, extra)
      await client.stepEnd(rerunStep, {
        wallMs: again.wallMs,
        result: again.code === 0 ? 'green' : 'red',
        ...(again.code === 0 ? {} : { gate: 'check', cause: 'code' }),
        ...(again.code === null ? {} : { exitCode: again.code }),
        detail: { kind: 'check', text: again.output },
      })
      if (again.code === 0) {
        await ended(run, { cause: 'flaky' })
        context.record.flaky.push(target)
        continue
      }
      if (again.couldNotRun || again.aborted) {
        await ended(run, { cause: 'infra' })
        return { result: 'red', failure: failureText(`make ${target}`, again.output), class: 'infra', ids: [`check:${target}`] }
      }

      const tests = redTests(again.output)
      const exhaustedNow = exhausted || showsExhaustion(again.output)
      if (tests.length > 0 && !exhaustedNow) {
        const base = await context.baseline.result(target)
        if (!base.unusable && base.red && maskedByBase(tests, base.tests)) {
          await ended(run, { cause: 'inherited' })
          context.record.masked.push({ check: target, tests })
          continue
        }
      }
      await ended(again, { cause: exhaustedNow ? 'env' : 'code' })
      return {
        result: 'red',
        failure: failureText(`make ${target}`, again.output),
        class: 'code',
        ids: [`check:${target}`, ...tests.map((name) => testId(target, name))],
        ...(exhaustedNow ? { exhausted: true } : {}),
      }
    }
    return { result: 'green' }
  },
})
