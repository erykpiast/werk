/**
 * A ticket's own held-out steps run in its own build. See #val-heldout-own.
 *
 * The held-out set ran after each merge and filed follow-ups for red steps: the builder of the
 * ticket never saw them, and the follow-up's builder saw only the step text, so 14% of planned
 * tickets went green on the first pass against 60% of follow-ups. Now the steps a ticket's author
 * wrote run on the ticket's own candidate, once its checks and grader pass. The builder gets the
 * step and what the test saw, never the test's source.
 *
 * A test is bound once, on the first candidate that reaches it, and kept. A test that passes is
 * then run on the base commit too: a test that passes there as well tests nothing new, and is
 * dropped from the gate. A step red on two passes in a row leaves the gate too: its builder had
 * the step and the output once, and a wrong or unfair test cannot hold a ticket for ever. The
 * run's digest lists it.
 *
 * A red test runs once more on the same candidate before it fails the pass (#val-heldout-own-rerun).
 * Green on the second run passes the step, with the cause flaky. A flaky pass is skipped when
 * the red passes in a row are counted: red, flaky, red is two in a row.
 *
 * A green pass whose steps are not all run gives them one more try before the merge
 * (#val-heldout-notrun-before-merge). The gate hands the build that try, and the build runs it
 * only once the candidate passed every other step, so it runs once per green candidate. A step
 * red on it fails the pass as usual. Steps still not run do not hold the merge: the pass record
 * lists them for the run digest.
 */
import type { Gate, GateOutcome } from './build.ts'
import { runHeldout } from './heldout.ts'
import { countRed } from './heldout-text.ts'
import type { Step, StepVerdict, Unmerged } from './heldout-text.ts'
import { runGit } from './prototype.ts'
import type { InflightWatch } from './prototype.ts'

export type OwnStepsOptions = {
  run: string
  ticketId: string
  repo: string
  /** The ticket's steps, once its author wrote them. */
  steps: () => Promise<Step[]>
  unmerged: () => Unmerged[]
  timeoutMs: number
  silenceMs: number
  sessionDir: string
  inflight?: InflightWatch
  signal?: AbortSignal
  pipelinePath?: string
  /** Called with the cost of each held-out session the gate runs. */
  cost: (usd: number) => void
}

/** Why a step is not in the gate. */
export type StepOut = 'vacuous' | 'repeated' | 'not-run'

/** The kept bound tests of a run are one store, read and written whole by each held-out run.
 *  Builds run side by side, so their held-out runs take turns. */
let turn: Promise<unknown> = Promise.resolve()
function inTurn<T>(f: () => Promise<T>): Promise<T> {
  const next = turn.then(f, f)
  turn = next.catch(() => undefined)
  return next
}

export function ownStepsGate(cwd: string, o: OwnStepsOptions): Gate {
  /** Steps whose test passed on the base commit too, or that went red twice the same way. */
  const out = new Map<string, StepOut>()
  /** Steps whose test is red on the base commit: proven to test this ticket's change. */
  const proven = new Set<string>()
  /** Steps red on the last pass that counted: a flaky pass does not count. */
  let redBefore = new Set<string>()
  const num = o.ticketId.split('/').pop()
  return async (ctx) => {
    const steps = (await o.steps()).filter((s) => !out.has(s.id))
    if (!steps.length || o.signal?.aborted) return { record: {} }
    const commit = (await runGit(ctx.worktree, ['rev-parse', 'HEAD'])).stdout.trim()
    const limits = {
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      sessionDir: o.sessionDir,
      inflight: o.inflight,
      signal: o.signal,
      pipelinePath: o.pipelinePath,
      repo: o.repo,
      run: o.run,
      after: o.ticketId,
    }
    const label = `own-${num}-${ctx.pass}`
    /** The red steps in a row are counted from the start of this pass, so the extra try before
     *  the merge counts them again over the whole pass, never twice. */
    const redAtStart = redBefore
    /** Run `list` on the candidate. A passing test not yet proven then runs on the base: green
     *  there too means it tests nothing new. */
    const runOn = async (list: Step[], at: string): Promise<StepVerdict[]> => {
      const h = await inTurn(() =>
        runHeldout(cwd, { ...limits, steps: list, label: at, tip: commit, unmerged: o.unmerged(), rerunRed: true }),
      )
      o.cost(h.costUsd)
      const byId = new Map(h.verdicts.map((v) => [v.id, v]))
      const unproven = list.filter((s) => byId.get(s.id)?.result === 'pass' && !proven.has(s.id))
      if (unproven.length) {
        const base = await inTurn(() =>
          runHeldout(cwd, { ...limits, steps: unproven, label: `${at}-base`, tip: ctx.base, unmerged: [], noRebind: true }),
        )
        o.cost(base.costUsd)
        for (const v of base.verdicts) {
          if (v.result === 'fail') proven.add(v.id)
          else if (v.result === 'pass') out.set(v.id, 'vacuous')
        }
      }
      return h.verdicts
    }
    /** The gate's outcome for the pass's verdicts. `notRun`: the steps still not run after the
     *  extra try before the merge (#val-heldout-notrun-before-merge). */
    const judge = (verdicts: StepVerdict[], notRun: string[] = []): GateOutcome => {
      // A step red on a pass whose builder already had the step and its output gets no third
      // try: it leaves the gate, whatever its output says now.
      // A flaky pass is skipped in the count (#val-heldout-own-rerun).
      const counted = countRed(redAtStart, verdicts)
      redBefore = counted.redNow
      for (const id of counted.repeated) out.set(id, 'repeated')
      const red = counted.red
      // #val-heldout-own-rerun: a step green only on its second run passes, and the pass record
      // keeps it as flaky for the next builder's brief, the fail measure and the run digest.
      const flaky = verdicts.filter((v) => v.flaky).map((v) => v.id)
      const record = {
        ownSteps: verdicts.map((v) => ({
          id: v.id,
          result: v.result,
          ...(v.flaky ? { flaky: true } : {}),
          ...(proven.has(v.id) ? { proven: true } : {}),
          ...(out.has(v.id) ? { out: out.get(v.id) } : {}),
        })),
        ...(flaky.length ? { flakySteps: flaky } : {}),
        ...(notRun.length && !red.length ? { notRunSteps: notRun } : {}),
      }
      if (!red.length) return { record }
      const text = (id: string) => steps.find((s) => s.id === id)!.text
      return {
        record,
        failure: {
          kind: 'check',
          cmd: `held-out step ${red.map((v) => v.id).join(', ')}`,
          code: 1,
          tail: red.map((v) => `${text(v.id)}\n\nWhat the test saw: ${v.detail}`).join('\n\n'),
        },
      }
    }
    const verdicts = await runOn(steps, label)
    const first = judge(verdicts)
    const notRunOf = (vs: StepVerdict[]) => vs.filter((v) => v.result === 'binder-error').map((v) => v.id)
    const notRun = notRunOf(verdicts)
    if (first.failure || !notRun.length) return first
    // #val-heldout-notrun-before-merge: a green pass has no next candidate to try its not-run
    // steps again, so a fresh test writer session tries them once more on this candidate before
    // the merge. A step the binder said needs another ticket's capability is not tried again: the
    // candidate still lacks it.
    return {
      ...first,
      beforeMerge: async () => {
        const again = await runOn(
          steps.filter((s) => notRun.includes(s.id)),
          `${label}-retry`,
        )
        const merged = verdicts.map((v) => again.find((a) => a.id === v.id) ?? v)
        return judge(merged, notRunOf(merged))
      },
    }
  }
}
