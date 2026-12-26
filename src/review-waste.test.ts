import { describe, expect, test } from 'bun:test'
import { actedOn, changedRanges, reviewActed, reviewFindingsIn, reviewOnRed, reviewOnRedDue } from './review-waste.ts'

const pass = (build: string, n: number, checks: boolean[]) => ({
  type: 'step.ended',
  payload: {
    build,
    ticket: 't',
    step: 'pass',
    pass: n,
    ms: 1,
    result: 'x',
    pass_end: { green: false, checks: checks.map((ok) => ({ ok })) },
  },
})
const review = (build: string, n: number, area: string, costUsd = 0.1) => ({
  type: 'step.ended',
  payload: { build, ticket: 't', step: 'session', name: `review-${area}-${n}`, ms: 1, result: 'ok', costUsd },
})

describe('reviewOnRed (#build-stages)', () => {
  test('counts the reviewer sessions of a pass with a red check, and what they cost', () => {
    const events = [
      ...['design', 'tests'].map((a) => review('b1', 1, a)),
      pass('b1', 1, [true, false]),
      ...['design', 'tests'].map((a) => review('b1', 2, a)),
      pass('b1', 2, [true, true]),
    ]
    const r = reviewOnRed(events)
    expect(r).toMatchObject({ reviews: 4, onRed: 2, share: 0.5 })
    expect(r.wastedUsd).toBeCloseTo(0.2, 5)
  })

  test('a grader session and another build with the same pass number are not counted', () => {
    const events = [
      { type: 'step.ended', payload: { build: 'b1', ticket: 't', step: 'session', name: 'grade-1', ms: 1, result: 'ok', costUsd: 1 } },
      review('b2', 1, 'design'),
      pass('b1', 1, [false]),
      pass('b2', 1, [true]),
    ]
    expect(reviewOnRed(events)).toMatchObject({ reviews: 1, onRed: 0, share: 0 })
  })

  test('no review gives a share of 0, and the decision is due only over the limit with enough reviews', () => {
    expect(reviewOnRed([])).toEqual({ reviews: 0, onRed: 0, share: 0, wastedUsd: 0 })
    expect(reviewOnRedDue({ reviews: 10, onRed: 9, share: 0.9, wastedUsd: 0 })).toBe(false)
    expect(reviewOnRedDue({ reviews: 20, onRed: 6, share: 0.3, wastedUsd: 0 })).toBe(false)
    expect(reviewOnRedDue({ reviews: 20, onRed: 7, share: 0.35, wastedUsd: 0 })).toBe(true)
  })
})

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,2 +10,3 @@ fn
-old
-old2
+new
+new2
+new3
@@ -40 +41,0 @@
-gone
diff --git a/src/new.ts b/src/new.ts
--- /dev/null
+++ b/src/new.ts
@@ -0,0 +1,2 @@
+x
`

describe('what the next pass does with a review finding (#ms-review-acted)', () => {
  test('reads the changed lines of the old side, by file', () => {
    const r = changedRanges(DIFF)
    expect(r.get('src/a.ts')).toEqual([
      [10, 11],
      [40, 40],
    ])
    expect(r.has('src/new.ts')).toBe(false)
  })

  test('a finding is acted on when code changed near its line, or anywhere in its file with no line', () => {
    const r = changedRanges(DIFF)
    const spots = [
      { file: 'src/a.ts', line: 15 },
      { file: './src/a.ts', line: 60 },
      { file: 'src/a.ts' },
      { file: 'src/b.ts', line: 1 },
      {},
    ]
    expect(actedOn(spots, r)).toEqual({ placed: 4, acted: 2, unplaced: 1 })
  })

  test('a failure carries the review findings of its own kind and of the extra failures', () => {
    const f = { kind: 'check', also: [{ kind: 'review', findings: [{ file: 'a.ts' }] }, { kind: 'grade' }] }
    expect(reviewFindingsIn(f)).toEqual([{ file: 'a.ts' }])
    expect(reviewFindingsIn({ kind: 'review', findings: [{ file: 'b.ts' }] })).toEqual([{ file: 'b.ts' }])
    expect(reviewFindingsIn(undefined)).toEqual([])
  })

  test('the share folds the pass records, and is 0 with none', () => {
    const p = (reviewActed: unknown) => ({
      type: 'step.ended',
      payload: { build: 'b', ticket: 't', step: 'pass', pass: 2, ms: 1, result: 'red', pass_end: { green: false, reviewActed } },
    })
    expect(reviewActed([p({ placed: 4, acted: 3, unplaced: 1 }), p({ placed: 2, acted: 0, unplaced: 0 }), p(undefined)])).toEqual({
      inBrief: 6,
      acted: 3,
      share: 0.5,
    })
    expect(reviewActed([])).toEqual({ inBrief: 0, acted: 0, share: 0 })
  })
})
