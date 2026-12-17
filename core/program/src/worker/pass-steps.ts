import type { Decision, Grade } from '@werk/board'
import { createStepRegistry, failureText, type HeldStep, type PortRange, type StepResult } from '@werk/build'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import type { RunBrief } from '@werk/wire'
import type { OverseerInput } from './agent.ts'
import type { Client } from './client.ts'
import { runCheck } from './checks.ts'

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
  /** The ticket's held-out steps (#val-heldout-own). */
  held: HeldHandle
  /** The decisions that the builders of the run recorded: the grader holds the diff to each as if it were a decided card (#build-agent-decisions). */
  decisions?: Decision[]
}

/** The steps of a pass, by rank. The grader registers here (#pipe-grader), then the review and the visual judge (#pipe-review, #pipe-visual-review), and each runs only when every step before it is green (#build-ticket). */
export const passSteps = createStepRegistry<PassContext>()

/** The checks: each make target the ticket lists, run by the loop. The exit codes are the verdict, and the first red check fails the pass. */
passSteps.register({
  name: 'check',
  rank: 10,
  async run(context): Promise<StepResult> {
    for (const target of context.checks) {
      const step = `${context.step}.check-${target}`
      await context.client.stepStart(step, 'check', `make ${target}`, context.step)
      const run = await runCheck(context.runner, context.cwd, target, context.signal, context.range, { WERK_SHOTS_DIR: context.shots })
      const green = run.code === 0
      const cause = run.couldNotRun ? 'infra' : 'code'
      await context.client.stepEnd(step, {
        wallMs: run.wallMs,
        result: green ? 'green' : 'red',
        ...(green ? {} : { gate: 'check', cause }),
        ...(run.code === null ? {} : { exitCode: run.code }),
        detail: { kind: 'check', text: run.output },
      })
      if (!green) return { result: 'red', failure: failureText(`make ${target}`, run.output), class: cause }
    }
    return { result: 'green' }
  },
})
