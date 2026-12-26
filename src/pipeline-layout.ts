/**
 * The columns of one pass's pipeline, derived from the steps the log recorded — #ui-board-pipeline.
 * No layout is written down here. Steps that ran at the same time share a column, and a step
 * that started after another ended gets the next column, so a pass whose checks, grader and
 * reviewers ran together (#build-stages) draws three columns, and an older pass that ran them
 * one after the other draws more. Pure.
 *
 * A step that never ran has no times. It takes the column that the same step had in the most
 * complete pass of the ticket (`reference`), but only when that pass followed #build-stages: the
 * static checks together before every other check, the grader and the review. A reference that
 * ran them one after the other is ignored, so a new pass never draws the old order. With no
 * usable reference, a step takes the column of its stage: a static check after the builder,
 * everything else together after that.
 */

export type StepKind = 'implement' | 'resolve' | 'static' | 'check' | 'grader' | 'review' | 'heldout'

/** When a step ran, in ms since the epoch. `e` is Infinity while it runs. */
export type Interval = { s: number; e: number }

const KIND_ORDER: StepKind[] = ['implement', 'resolve', 'static', 'check', 'grader', 'review', 'heldout']
const KIND_NAME: Record<StepKind, string> = {
  implement: 'Implement',
  resolve: 'Resolve',
  static: 'Static checks',
  check: 'Checks',
  grader: 'Grader',
  review: 'Review',
  heldout: 'Held-out',
}

/** A column's title, from the kinds of the steps in it: "Static checks", "Checks + Grader + Review". */
export function columnTitle(kinds: Iterable<StepKind>): string {
  const set = new Set(kinds)
  return KIND_ORDER.filter((k) => set.has(k))
    .map((k) => KIND_NAME[k])
    .join(' + ')
}

type Step = { key: string; kind: StepKind }

/** The stage a step belongs to when nothing was recorded for it (#build-stages). */
const stageOf = (k: StepKind) => (k === 'implement' || k === 'resolve' ? 0 : k === 'static' ? 1 : k === 'heldout' ? 3 : 2)

/** True when the reference puts the static checks in one column that comes before every column
 *  holding another check, the grader or the review (#build-stages). */
function followsStages(reference: string[][], kind: Map<string, StepKind>): boolean {
  const colsOf = (pred: (k: StepKind) => boolean) =>
    new Set(reference.flatMap((c, i) => (c.some((key) => kind.has(key) && pred(kind.get(key)!)) ? [i] : [])))
  const stat = colsOf((k) => k === 'static')
  const rest = colsOf((k) => k !== 'static' && k !== 'implement' && k !== 'resolve' && k !== 'heldout')
  if (stat.size > 1 || rest.size > 1) return false
  return !stat.size || !rest.size || Math.max(...stat) < Math.min(...rest)
}

/**
 * Columns of step keys, left to right. `steps` lists every step of the pass in a stable order;
 * `times` holds the ones that ran. `reference` is the layout of the fullest pass of the ticket.
 */
export function layoutColumns(steps: Step[], times: ReadonlyMap<string, Interval>, reference: string[][] = []): string[][] {
  const order = new Map(steps.map((s, i) => [s.key, i]))
  const kind = new Map(steps.map((s) => [s.key, s.kind]))
  if (!followsStages(reference, kind)) reference = []
  const ran = steps
    .filter((s) => times.has(s.key))
    .sort(
      (a, b) =>
        times.get(a.key)!.s - times.get(b.key)!.s ||
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        order.get(a.key)! - order.get(b.key)!,
    )
  const cols: { keys: string[]; end: number }[] = []
  for (const s of ran) {
    const t = times.get(s.key)!
    const last = cols.at(-1)
    if (last && t.s < last.end) {
      last.keys.push(s.key)
      last.end = Math.max(last.end, t.e)
    } else cols.push({ keys: [s.key], end: t.e })
  }
  const out = cols.map((c) => c.keys)
  const refCol = (key: string) => reference.findIndex((c) => c.includes(key))
  for (const s of steps.filter((x) => !times.has(x.key))) {
    // 1. The column that holds most of the steps which shared a column with it in the reference.
    const r = refCol(s.key)
    let at = -1
    if (r >= 0) {
      let best = 0
      out.forEach((c, i) => {
        const shared = c.filter((k) => reference[r].includes(k)).length
        if (shared > best) {
          best = shared
          at = i
        }
      })
      // 2. No shared step: after the last column that holds a step from an earlier reference column.
      if (at < 0) {
        const before = out.reduce((acc, c, i) => (c.some((k) => refCol(k) >= 0 && refCol(k) < r) ? i : acc), -1)
        out.splice(before + 1, 0, [s.key])
        continue
      }
    } else {
      // 3. No reference: the column of a recorded step of the same stage (#build-stages).
      at = out.findIndex((c) => c.some((k) => stageOf(kind.get(k)!) === stageOf(s.kind)))
      if (at < 0) {
        const before = out.reduce((acc, c, i) => (c.some((k) => stageOf(kind.get(k)!) < stageOf(s.kind)) ? i : acc), -1)
        out.splice(before + 1, 0, [s.key])
        continue
      }
    }
    out[at].push(s.key)
  }
  return out.map((c) =>
    [...c].sort((a, b) => KIND_ORDER.indexOf(kind.get(a)!) - KIND_ORDER.indexOf(kind.get(b)!) || order.get(a)! - order.get(b)!),
  )
}
