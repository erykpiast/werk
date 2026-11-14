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
 */
import type { Gate } from './build.ts'
import { runHeldout } from './heldout.ts'
import { redPrint } from './heldout-text.ts'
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
  const lastRed = new Map<string, string>()
  const num = o.ticketId.split('/').pop()
  return async (ctx) => {
    const steps = (await o.steps()).filter((s) => !out.has(s.id))
    if (!steps.length || o.signal?.aborted) return { record: {} }
    const commit = (await runGit(ctx.worktree, ['rev-parse', 'HEAD'])).stdout.trim()
    const limits = { timeoutMs: o.timeoutMs, silenceMs: o.silenceMs, sessionDir: o.sessionDir, inflight: o.inflight, signal: o.signal, pipelinePath: o.pipelinePath, repo: o.repo, run: o.run, after: o.ticketId }
    const h = await inTurn(() => runHeldout(cwd, { ...limits, steps, label: `own-${num}-${ctx.pass}`, tip: commit, unmerged: o.unmerged() }))
    o.cost(h.costUsd)
    const byId = new Map(h.verdicts.map((v) => [v.id, v]))
    // A passing test not yet proven runs on the base: green there too means it tests nothing new.
    const unproven = steps.filter((s) => byId.get(s.id)?.result === 'pass' && !proven.has(s.id))
    if (unproven.length) {
      const base = await inTurn(() => runHeldout(cwd, { ...limits, steps: unproven, label: `own-${num}-${ctx.pass}-base`, tip: ctx.base, unmerged: [], noRebind: true }))
      o.cost(base.costUsd)
      for (const v of base.verdicts) {
        if (v.result === 'fail') proven.add(v.id)
        else if (v.result === 'pass') out.set(v.id, 'vacuous')
      }
    }
    // A step red on a pass whose builder already had the step and its output gets no third
    // try: it leaves the gate, whatever its output says now.
    const red: StepVerdict[] = []
    for (const v of h.verdicts) {
      if (v.result !== 'fail') {
        lastRed.delete(v.id)
        continue
      }
      if (lastRed.has(v.id)) out.set(v.id, 'repeated')
      else {
        lastRed.set(v.id, redPrint(v.detail))
        red.push(v)
      }
    }
    const record = {
      ownSteps: h.verdicts.map((v) => ({ id: v.id, result: v.result, ...(proven.has(v.id) ? { proven: true } : {}), ...(out.has(v.id) ? { out: out.get(v.id) } : {}) })),
    }
    if (!red.length) return { record }
    const text = (id: string) => steps.find((s) => s.id === id)!.text
    return {
      record,
      failure: { kind: 'check', cmd: `held-out step ${red.map((v) => v.id).join(', ')}`, code: 1, tail: red.map((v) => `${text(v.id)}\n\nWhat the test saw: ${v.detail}`).join('\n\n') },
    }
  }
}
