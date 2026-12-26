/**
 * The share of one-card diagram runs that stayed local (#ui-diagram-redraw-rate). Pure: it
 * folds the diagram-run events of the pipeline log and counts them over a window. The sync job
 * writes the events (sysdiag-sync.ts); the server reads the window from the kill criterion of
 * #ui-diagram-redraw.
 */
import type { DiagramRunEnded, PipelineEvent } from './pipeline.ts'

/** One finished diagram run, as the pipeline log holds it. */
export type DiagramRun = Omit<DiagramRunEnded, 'stage' | 'step'> & { at: string }

/** Every finished diagram run in the log, in log order. Other steps are not runs. */
export function diagramRuns(events: PipelineEvent[]): DiagramRun[] {
  const out: DiagramRun[] = []
  for (const e of events) {
    if (e.type !== 'step.ended') continue
    const p = e.payload as Partial<DiagramRunEnded>
    if (p.stage !== 'diagram' || p.step !== 'diagram') continue
    if (p.result !== 'updated' && p.result !== 'unchanged' && p.result !== 'failed') continue
    const { stage: _s, step: _t, ...rest } = p as DiagramRunEnded
    out.push({ ...rest, cards: Array.isArray(p.cards) ? p.cards : [], at: e.at })
  }
  return out
}

/** One restructure in the window: when, why, and the cards whose change started it. */
export type Restructure = { at: string; reason: string; cards: string[] }

export type RedrawRate = {
  /** Updated runs that exactly one card started, by what they declared. */
  local: number
  restructure: number
  /** An updated one-card run that declared no kind: counted, but in neither side of the share. */
  undeclared: number
  /** Updated runs that more than one card started (or none could be named). */
  batched: number
  unchanged: number
  failed: number
  /** The sample of the share: one-card updated runs that declared local or restructure. */
  n: number
  /** local / n, or null with no sample. */
  share: number | null
  /** Each restructure in the window, batched or not, newest first. */
  restructures: Restructure[]
}

/**
 * The counts over the runs that finished at or after `since` (ms). A batched run cannot say
 * what one card does, so only updated runs that one card started make the share; the rest
 * are counted beside it, so a small sample shows.
 */
export function redrawRate(runs: DiagramRun[], since = -Infinity): RedrawRate {
  const r: RedrawRate = {
    local: 0,
    restructure: 0,
    undeclared: 0,
    batched: 0,
    unchanged: 0,
    failed: 0,
    n: 0,
    share: null,
    restructures: [],
  }
  for (const run of runs) {
    if (!(Date.parse(run.at) >= since)) continue
    if (run.result === 'unchanged') r.unchanged++
    else if (run.result === 'failed') r.failed++
    else {
      if (run.kind === 'restructure') r.restructures.push({ at: run.at, reason: run.reason ?? '', cards: run.cards })
      if (run.cards.length !== 1) r.batched++
      else if (run.kind === 'local') r.local++
      else if (run.kind === 'restructure') r.restructure++
      else r.undeclared++
    }
  }
  r.n = r.local + r.restructure
  r.share = r.n ? r.local / r.n : null
  r.restructures.sort((a, b) => b.at.localeCompare(a.at))
  return r
}

const DAY_MS = 86_400_000

/** "30d" as days. Null when the text is not a whole number of days. */
export function windowDays(text: string | undefined): number | null {
  const m = /^\s*(\d+)\s*d\s*$/.exec(text ?? '')
  return m ? Number(m[1]) : null
}

/** The criterion fields the gauge reads. With no criterion the share has no state. */
export type RedrawCriterion = { window?: string } | undefined

export type RedrawGauge = RedrawRate & {
  /** Whether #ui-diagram-redraw holds a metric kill criterion. */
  criterion: boolean
  /** The window the counts cover, in days, or null for all time. */
  days: number | null
}

/**
 * The gauge's numbers. The window is the criterion's own; a criterion with no readable window,
 * or no criterion at all, falls back to the Measure tab's window (`fallbackDays`, null = all).
 */
export function redrawGauge(runs: DiagramRun[], criterion: RedrawCriterion, now: number, fallbackDays: number | null): RedrawGauge {
  const d = windowDays(criterion?.window) ?? fallbackDays
  const rate = redrawRate(runs, d === null ? -Infinity : now - d * DAY_MS)
  return { ...rate, criterion: !!criterion, days: d }
}
