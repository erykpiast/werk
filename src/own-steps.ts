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
 * dropped from the gate.
 *
 * A step red on two passes in a row goes to a judge that is not the builder
 * (#val-heldout-own-leaves). A wrong step is rewritten and run on the same candidate. Any other
 * ruling takes the step out of the gate, so no step red twice holds a ticket: a product fault
 * goes into a follow-up ticket, because a builder near its cap would park a ticket that is done
 * but for that gap. A test that the judge finds wrong is written again once, and its step stays
 * in the gate when the new test passes (#val-heldout-judge-wrong-test). With no judge, as in a replay, the step leaves the gate.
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
import { readFileSync } from 'node:fs'
import type { Gate, GateContext, GateOutcome } from './build.ts'
import { evidenceFile, OUTPUT_FILE } from './heldout-evidence.ts'
import { runHeldout } from './heldout.ts'
import { countRed } from './heldout-text.ts'
import type { Step, StepVerdict, Unmerged } from './heldout-text.ts'
import { runGit } from './prototype.ts'
import type { InflightWatch } from './prototype.ts'
import type { Repair, RepairRun, Settled } from './step-judge.ts'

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
  judge?: (o: {
    step: Step
    /** What the test saw: the verdict's detail and the test's whole output. */
    output: string
    /** Names the judge's session, unique in the build. */
    label: string
    pass: number
    session: GateContext['session']
    report?: string
  }) => Promise<Settled>
  /** Writes the tests of steps again, when the judge asks for it. */
  repair?: (repairs: Repair[], label: string, run: RepairRun) => ReturnType<RepairRun>
}

/** Why a step is not in the gate. `repeated`: red twice. `dropped`: the judge found it wrong.
 *  `followup`: a product fault that a follow-up ticket carries. */
export type StepOut = 'vacuous' | 'repeated' | 'dropped' | 'followup' | 'not-run'

/** The kept bound tests of a run are one store, read and written whole by each held-out run.
 *  Builds run side by side, so their held-out runs take turns. */
let turn: Promise<unknown> = Promise.resolve()
function inTurn<T>(f: () => Promise<T>): Promise<T> {
  const next = turn.then(f, f)
  turn = next.catch(() => undefined)
  return next
}

export function ownStepsGate(cwd: string, o: OwnStepsOptions): Gate {
  /** Steps that left the gate. */
  const out = new Map<string, StepOut>()
  /** Steps whose test is red on the base commit: proven to test this ticket's change. */
  const proven = new Set<string>()
  /** Steps red on the last pass that counted: a flaky pass does not count. */
  let redBefore = new Set<string>()
  const num = o.ticketId.split('/').pop()
  return async (ctx) => {
    let steps = (await o.steps()).filter((s) => !out.has(s.id))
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
    /** The verdicts of the pass as the judge left them: a rewritten step has its new one. */
    let latest: StepVerdict[] = []
    /** Run `list` on the candidate. A passing test not yet proven then runs on the base: green
     *  there too means it tests nothing new. */
    const runOn = async (list: Step[], at: string, repair?: Record<string, string>): Promise<StepVerdict[]> => {
      const h = await inTurn(() =>
        runHeldout(cwd, {
          ...limits,
          steps: list,
          label: at,
          tip: commit,
          unmerged: o.unmerged(),
          rerunRed: true,
          ...(repair ? { repair } : {}),
        }),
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
    /** Judge a step that is red for the second time. Returns its verdict when it stays red, or
     *  the verdict of its rewritten text; the step that left the gate keeps its own. */
    const judged = async (v: StepVerdict, at: string): Promise<{ v: StepVerdict; red: boolean }> => {
      // A step that left the gate earlier in this pass is judged once.
      if (out.has(v.id)) return { v, red: false }
      if (!o.judge) {
        out.set(v.id, 'repeated')
        return { v, red: false }
      }
      const whole = evidenceFile(cwd, o.run, at, v.id, OUTPUT_FILE)
      const r = await o.judge({
        step: steps.find((s) => s.id === v.id)!,
        output: [v.detail, whole ? readFileSync(whole, 'utf8') : ''].filter(Boolean).join('\n\n'),
        label: at,
        pass: ctx.pass,
        session: ctx.session,
        ...(ctx.report ? { report: ctx.report } : {}),
      })
      o.cost(r.costUsd)
      if (r.action === 'rewritten' && r.step) {
        // A new text is a new step: its test is written, proven and counted again.
        const next = r.step
        steps = steps.map((s) => (s.id === v.id ? next : s))
        proven.delete(v.id)
        redBefore.delete(v.id)
        redAtStart.delete(v.id)
        const again = (await runOn([next], `${at}-judged`))[0]!
        const red = again.result === 'fail' && !out.has(v.id)
        if (red) redBefore.add(v.id)
        return { v: again, red }
      }
      if (r.repair && o.repair) {
        // #val-heldout-judge-wrong-test: a new test is proven again. `runOn` counts its cost.
        proven.delete(v.id)
        const step = steps.find((s) => s.id === v.id)!
        const fixed = await o.repair([{ step, why: r.repair }], `${at}-repair`, async (list, label, reasons) => ({
          verdicts: await runOn(list, label, reasons),
          costUsd: 0,
        }))
        const again = fixed.verdicts[0]!
        if (again.result === 'pass') {
          redBefore.delete(v.id)
          redAtStart.delete(v.id)
        } else out.set(v.id, 'repeated')
        return { v: again, red: false }
      }
      out.set(v.id, r.action === 'product' ? 'followup' : r.action === 'dropped' ? 'dropped' : 'repeated')
      return { v, red: false }
    }
    /** The gate's outcome for the pass's verdicts. `notRun`: the steps still not run after the
     *  extra try before the merge (#val-heldout-notrun-before-merge). */
    const judge = async (all: StepVerdict[], at: string, notRun: string[] = []): Promise<GateOutcome> => {
      // A step red on a pass whose builder already had the step and its output is judged,
      // whatever its output says now.
      // A flaky pass is skipped in the count (#val-heldout-own-rerun).
      const counted = countRed(redAtStart, all)
      redBefore = counted.redNow
      const red = [...counted.red]
      let verdicts = all
      // One at a time: a rewritten step runs on the candidate before the next step is judged.
      for (const id of counted.repeated) {
        if (o.signal?.aborted) break
        const r = await judged(all.find((v) => v.id === id)!, at)
        verdicts = verdicts.map((v) => (v.id === id ? r.v : v))
        if (r.red) red.push(r.v)
      }
      latest = verdicts
      // A step green only on its second run passes (#val-heldout-own-rerun), and the pass record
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
    const first = await judge(verdicts, label)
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
        const merged = latest.map((v) => again.find((a) => a.id === v.id) ?? v)
        return judge(merged, `${label}-retry`, notRunOf(merged))
      },
    }
  }
}
