// The fold-time file, kept small (#map-fold-replay). The page polls routes that fold the log, so
// one line for each fold grows by tens of thousands of lines a day. The trend needs one summary
// for each hour, and only a slow fold needs its own line. Pure: text in, text out.

export type FoldTime = {
  /** When the fold ran. A summary holds the start of its hour. */
  at: string
  /** The log size the fold replayed. */
  events: number
  ms: number
  /** The read that ran the fold: a view, a route, or a command. */
  via: string
  /** Only on a summary: the folds it stands for. `events` and `ms` are then their medians. */
  n?: number
  p95?: number
  max?: number
}

/** A fold slower than this keeps its own line. */
export const SLOW_FOLD_MS = 250
const HOUR = 36e5

/** One line of the file, or nothing for a line cut off mid-write or of another shape. */
export function parseFoldTime(line: string): FoldTime | undefined {
  let e: Record<string, unknown>
  try {
    e = Object(JSON.parse(line))
  } catch {
    return
  }
  const ms = Number(e.ms)
  const events = Number(e.events)
  if (typeof e.at !== 'string' || !Number.isFinite(ms) || !Number.isFinite(events)) return
  const row: FoldTime = { at: e.at, events, ms, via: String(e.via ?? '') }
  if (e.n === undefined) return row
  return { ...row, n: Number(e.n), p95: Number(e.p95), max: Number(e.max) }
}

/** The nearest-rank quantile of numbers in rising order. */
const quantile = (sorted: number[], q: number) => sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ?? 0

function summary(hour: number, rows: FoldTime[]): FoldTime {
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b)
  const events = rows.map((r) => r.events).sort((a, b) => a - b)
  return {
    at: new Date(hour).toISOString(),
    events: quantile(events, 0.5),
    ms: quantile(ms, 0.5),
    via: 'summary',
    n: rows.length,
    p95: quantile(ms, 0.95),
    max: quantile(ms, 1),
  }
}

/**
 * Replace the folds of each full hour before `now` with one summary line. These lines stay as
 * they are: a slow fold, a fold of the current hour, a summary, and a line this cannot read.
 */
export function compactFoldTimes(text: string, now: number): string {
  const cutoff = now - (now % HOUR)
  const out: (string | { hour: number; rows: FoldTime[] })[] = []
  const hours = new Map<number, FoldTime[]>()
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const row = parseFoldTime(line)
    const at = row ? Date.parse(row.at) : Number.NaN
    if (!row || row.n !== undefined || row.ms > SLOW_FOLD_MS || !(at < cutoff)) {
      out.push(line)
      continue
    }
    const hour = at - (at % HOUR)
    let rows = hours.get(hour)
    if (!rows) {
      rows = []
      hours.set(hour, rows)
      out.push({ hour, rows })
    }
    rows.push(row)
  }
  return out.map((o) => `${typeof o === 'string' ? o : JSON.stringify(summary(o.hour, o.rows))}\n`).join('')
}
