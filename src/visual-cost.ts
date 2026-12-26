/**
 * What the visual judge costs, beside what it finds (#ms-visual-cost). The judge's sessions are
 * steps of their own in the pipeline log, named `visual-<pass>`, so this fold can set them apart
 * from the builder passes and the code review. The kill criterion of #pipe-visual-review reads
 * the share of cost.
 */
import { distribution } from './cost.ts'
import { foldPasses, type BuildStepEnded, type PipelineEvent } from './pipeline.ts'
import { BLOCKING } from './rubric.ts'

/** The session name of a visual judge, by pass. */
export const isVisualSession = (name: string | undefined) => /^visual-\d+$/.test(name ?? '')

/** One judged ticket, over all its builds. `ms` and `costUsd` are the ticket's whole passes,
 *  the judge included. `at` is when its last pass started; the tickets come oldest first. */
export type VisualTicket = {
  ticket: string
  at: string
  costUsd: number
  ms: number
  judgeUsd: number
  judgeMs: number
  costShare: number
  timeShare: number
  blocking: number
}

export type VisualCost = { tickets: VisualTicket[]; costShare: ReturnType<typeof distribution>; timeShare: ReturnType<typeof distribution> }

export function visualCost(events: PipelineEvent[]): VisualCost {
  const judge = new Map<string, { usd: number; ms: number }>()
  for (const e of events) {
    const p = e.payload as BuildStepEnded
    if (e.type !== 'step.ended' || p.step !== 'session' || !isVisualSession(p.name)) continue
    const j = judge.get(p.ticket) ?? { usd: 0, ms: 0 }
    judge.set(p.ticket, { usd: j.usd + (p.costUsd ?? 0), ms: j.ms + (p.ms ?? 0) })
  }
  // A ticket with no screen change has no judge step, and is not in the denominator.
  const all = new Map<string, { at: string; usd: number; ms: number; blocking: number }>()
  for (const p of foldPasses(events)) {
    if (!judge.has(p.ticket)) continue
    const t = all.get(p.ticket) ?? { at: '', usd: 0, ms: 0, blocking: 0 }
    const visual = Array.isArray(p.visual) ? (p.visual as Array<{ severity?: string }>) : []
    const blocking = visual.filter((f) => (BLOCKING as readonly string[]).includes(f.severity ?? '')).length
    // biome-ignore lint/complexity/useMathMinMax: `at` is an ISO timestamp string, and Math.max would return NaN
    all.set(p.ticket, { at: p.at > t.at ? p.at : t.at, usd: t.usd + p.costUsd, ms: t.ms + p.ms, blocking: t.blocking + blocking })
  }
  const tickets = [...all]
    .map(([ticket, t]) => {
      const j = judge.get(ticket)!
      return {
        ticket,
        at: t.at,
        costUsd: t.usd,
        ms: t.ms,
        judgeUsd: j.usd,
        judgeMs: j.ms,
        costShare: t.usd > 0 ? j.usd / t.usd : 0,
        timeShare: t.ms > 0 ? j.ms / t.ms : 0,
        blocking: t.blocking,
      }
    })
    .sort((a, b) => a.at.localeCompare(b.at))
  return { tickets, costShare: distribution(tickets.map((t) => t.costShare)), timeShare: distribution(tickets.map((t) => t.timeShare)) }
}
