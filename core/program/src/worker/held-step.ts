import type { HeldLine } from '@werk/board'
import { type StepResult, settleSteps } from '@werk/build'
import { heldRun } from './held-run.ts'
import { readState, writeState } from './held-store.ts'
import { type PassContext, passSteps } from './pass-steps.ts'

/**
 * The held-out step (#val-heldout-own): once a candidate passes its checks, its grader, its review and its visual judge, the ticket's steps run on it. A binder binds the steps that
 * have no test yet, on the first candidate that reaches them, and later passes run the kept tests with no binder session (#val-heldout-bind-new). A red step goes back to the
 * builder as the step's text and what its test saw, and a step that was not run fails nothing (#val-heldout-notrun).
 */
async function heldStep(context: PassContext): Promise<StepResult> {
  const { client, held } = context
  const steps = await held.steps()
  if (steps.length === 0) return { result: 'green' }
  const state = readState(held.root, held.word)
  const stepId = `${context.step}.held-out`
  await client.stepStart(stepId, 'held-out', `held-out steps of pass ${context.pass}`, context.step)
  const started = Date.now()
  const live = steps.filter((step) => state.left[step.id] === undefined)
  const run =
    live.length === 0
      ? { runs: new Map(), base: new Map(), bound: [] as string[] }
      : await heldRun({
          client,
          runner: context.runner,
          harness: context.harness,
          repo: context.repo,
          main: context.main,
          root: held.root,
          word: held.word,
          candidate: context.cwd,
          steps: live,
          state,
          step: stepId,
          range: context.range,
          shots: context.shots,
          logBase: context.logBase,
          signal: context.signal,
        })
  const settled = settleSteps({ steps, state: { ...state, bound: [...state.bound, ...run.bound] }, runs: run.runs, base: run.base })
  // A run that a stop ended leaves the steps as they were.
  if (!context.signal.aborted) writeState(held.root, held.word, settled.state)
  const lines: HeldLine[] = settled.lines
  await client.record({ type: 'board:held-out', id: context.ticket, pass: context.pass, lines })
  const failed = settled.failure !== undefined
  await client.stepEnd(stepId, {
    wallMs: Date.now() - started,
    result: failed ? 'red' : 'green',
    ...(failed ? { gate: 'held-out', cause: 'code' } : {}),
  })
  return failed ? { result: 'red', failure: settled.failure as string, class: 'code' } : { result: 'green' }
}

passSteps.register({ name: 'held-out', rank: 50, run: heldStep })
