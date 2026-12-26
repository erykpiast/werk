/**
 * How many reviewer sessions ran in a pass where a check was red (#build-stages).
 * The review runs beside the checks, so a red check can leave its sessions unused. A pure fold
 * over the pipeline log, which the Measure tab and the review of that decision read.
 */
import type { BuildStepEnded } from './pipeline.ts'

/** The share at which the decision to run the review beside the checks is due for a review. */
export const REVIEW_ON_RED_LIMIT = 0.3

export type ReviewOnRed = {
  /** Reviewer sessions that ended, in all passes. */
  reviews: number
  /** Those whose pass had a red check. */
  onRed: number
  /** onRed / reviews, 0 with no review. */
  share: number
  /** What the reviewer sessions of red passes cost. */
  wastedUsd: number
}

const REVIEW_SESSION = /^review-.+-(\d+)$/

export function reviewOnRed(events: ReadonlyArray<{ type: string; payload: unknown }>): ReviewOnRed {
  const redPass = new Set<string>()
  const sessions: Array<{ key: string; costUsd: number }> = []
  for (const e of events) {
    if (e.type !== 'step.ended') continue
    const p = e.payload as BuildStepEnded
    if (p.step === 'pass' && p.pass !== undefined) {
      const checks = p.pass_end?.checks
      if (Array.isArray(checks) && checks.some((c) => (c as { ok?: boolean }).ok === false)) redPass.add(`${p.build}#${p.pass}`)
    } else if (p.step === 'session') {
      const m = REVIEW_SESSION.exec(p.name ?? '')
      if (m) sessions.push({ key: `${p.build}#${m[1]}`, costUsd: p.costUsd ?? 0 })
    }
  }
  const red = sessions.filter((s) => redPass.has(s.key))
  return {
    reviews: sessions.length,
    onRed: red.length,
    share: sessions.length ? red.length / sessions.length : 0,
    wastedUsd: red.reduce((n, s) => n + s.costUsd, 0),
  }
}

/** True when the share is over the limit, and enough reviews ran to say so. */
export const reviewOnRedDue = (r: ReviewOnRed, minReviews = 20) => r.reviews >= minReviews && r.share > REVIEW_ON_RED_LIMIT

/** Where a review finding points. A finding with no file cannot be placed. */
export type FindingSpot = { file?: string; line?: number }

const norm = (f: string) => f.replace(/^\.\//, '')

/** The lines of the OLD side that a `git diff -U0` changed, by file. A finding names a line of
 *  the tree the reviewer read, which is the old side of the next pass's diff. */
export function changedRanges(diff: string): Map<string, Array<[number, number]>> {
  const out = new Map<string, Array<[number, number]>>()
  let file: string | undefined
  for (const l of diff.split('\n')) {
    if (l.startsWith('--- ')) {
      file = l.startsWith('--- a/') ? norm(l.slice(6)) : undefined
      if (file && !out.has(file)) out.set(file, [])
      continue
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+/.exec(l)
    if (h && file) {
      const start = Number(h[1])
      const len = h[2] === undefined ? 1 : Number(h[2])
      out.get(file)!.push([start, Math.max(start, start + len - 1)])
    }
  }
  return out
}

/** How many of the findings the next pass acted on: it changed code within `near` lines of the
 *  named line, or, with no line, anywhere in the named file. `unplaced` findings name no file. */
export function actedOn(findings: readonly FindingSpot[], ranges: Map<string, Array<[number, number]>>, near = 10) {
  let placed = 0
  let acted = 0
  for (const f of findings) {
    if (!f.file) continue
    placed++
    const hunks = ranges.get(norm(f.file))
    if (!hunks?.length) continue
    if (f.line === undefined || hunks.some(([a, b]) => a - near <= f.line! && f.line! <= b + near)) acted++
  }
  return { placed, acted, unplaced: findings.length - placed }
}

/** The review findings that a failure carries into the next brief, the extra failures too. */
export function reviewFindingsIn(
  f: { kind: string; findings?: FindingSpot[]; also?: Array<{ kind: string; findings?: FindingSpot[] }> } | undefined,
): FindingSpot[] {
  if (!f) return []
  return [f, ...(f.also ?? [])].flatMap((x) => (x.kind === 'review' ? (x.findings ?? []) : []))
}

export type ReviewActed = { inBrief: number; acted: number; share: number }

/** What share of the blocking review findings that went into a brief the next pass acted on
 *  (#ms-review-acted). Reads the pass records. */
export function reviewActed(events: ReadonlyArray<{ type: string; payload: unknown }>): ReviewActed {
  let inBrief = 0
  let acted = 0
  for (const e of events) {
    if (e.type !== 'step.ended') continue
    const p = e.payload as BuildStepEnded
    const r = p.step === 'pass' ? (p.pass_end?.reviewActed as { placed?: number; acted?: number } | undefined) : undefined
    if (r) {
      inBrief += r.placed ?? 0
      acted += r.acted ?? 0
    }
  }
  return { inBrief, acted, share: inBrief ? acted / inBrief : 0 }
}
