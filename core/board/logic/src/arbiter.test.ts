import { expect, test } from 'bun:test'
import type { BoardEvent } from './events.ts'
import { foldBoard, refusal } from './fold.ts'

const at = '2026-01-01T00:00:00Z'
const ev = (type: string, fields: Record<string, unknown>, actor = 'agent'): BoardEvent => ({ type, at, actor, ...fields })
const planned = ev('board:planned', { id: 'w/01', title: 'One', blockedBy: [] })
const run = ev('board:run-started', { run: 'w.r1', subtree: 'w', pid: 1, commit: 'abc' })
const building = ev('board:moved', { id: 'w/01', to: 'building', maker: 'trigger', reason: '' })
const start = ev('board:build-started', { id: 'w/01', run: 'w.r1' })
const line = (item: string, passed: boolean) => ({
  item,
  score: passed ? 4 : 2,
  gap: passed ? '' : 'a gap',
  decision: false,
  regression: false,
  passed,
})
const graded = ev('board:graded', { id: 'w/01', pass: 1, lines: [line('criterion-1', false), line('scope', true)], missing: [] })
const base = [planned, run, building, start, graded]
const named = (fields: Record<string, unknown>) => ev('board:cause-named', { id: 'w/01', reason: 'why', ...fields })

test('a builder names a cause with its reason, and the record keeps the passes the ticket had ended', () => {
  const pass = ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'red', class: 'code', hint: 'builder-error' })
  const s = foldBoard([...base, pass, named({ cause: 'builder-error' })])
  expect(s.setAside).toEqual([])
  expect(s.tickets.get('w/01')?.named).toEqual({ cause: 'builder-error', reason: 'why', passes: 1 })
  // A new build starts with no cause named.
  expect(foldBoard([...base, named({ cause: 'conflict' }), start]).tickets.get('w/01')?.named).toBeUndefined()
})

test('a cause record of check infrastructure or flaky is refused, and so is a cause that no rule knows', () => {
  const b = foldBoard(base)
  for (const cause of ['check-infrastructure', 'infra', 'flaky']) {
    expect(refusal(b, named({ cause }))).toContain(`never names ${cause}`)
  }
  expect(refusal(b, named({ cause: 'bad luck' }))).toContain('not a cause a builder names')
  expect(refusal(b, named({ cause: 'builder-error', reason: ' ' }))).toContain('reason')
  expect(foldBoard([...base, named({ cause: 'flaky' })]).tickets.get('w/01')?.named).toBeUndefined()
})

test('a spec gap names its question, a false finding names the failed grader lines it disputes, and no other cause carries either', () => {
  const b = foldBoard(base)
  expect(refusal(b, named({ cause: 'spec-gap' }))).toContain('question')
  expect(refusal(b, named({ cause: 'spec-gap', question: 'How many retries?' }))).toBeUndefined()
  expect(refusal(b, named({ cause: 'builder-error', question: 'How many?' }))).toContain('only a spec gap')
  expect(refusal(b, named({ cause: 'false-finding' }))).toContain('names each grader line')
  expect(refusal(b, named({ cause: 'false-finding', lines: [{ item: 'criterion-1', reason: 'the test is there' }] }))).toBeUndefined()
  expect(refusal(b, named({ cause: 'false-finding', lines: [{ item: 'scope', reason: 'r' }] }))).toContain('not a failed line')
  expect(refusal(b, named({ cause: 'false-finding', lines: [{ item: 'criterion-1', reason: '' }] }))).toContain('names each grader line')
  expect(refusal(b, named({ cause: 'conflict', lines: [{ item: 'criterion-1', reason: 'r' }] }))).toContain('only a false finding')
  expect(refusal(foldBoard([planned]), named({ cause: 'builder-error' }))).toContain('only a building ticket')
})

test('an arbiter start counts by cause in its run, and a run with no start has zero', () => {
  expect(foldBoard(base).runs.get('w.r1')?.arbiter).toEqual({ gap: 0, dispute: 0 })
  const started = (cause: string) => ev('board:arbiter-started', { id: 'w/01', run: 'w.r1', cause })
  const s = foldBoard([...base, started('gap'), started('dispute'), started('gap')])
  expect(s.runs.get('w.r1')?.arbiter).toEqual({ gap: 2, dispute: 1 })
  expect(refusal(foldBoard(base), started('whim'))).toContain('gap or for a dispute')
  expect(refusal(foldBoard(base), ev('board:arbiter-started', { id: 'w/01', run: 'nope', cause: 'gap' }))).toContain('names its run')
})

test('a ruling waives or upholds a line once, and a waived line stays waived', () => {
  const ruled = ev('board:ruled', {
    id: 'w/01',
    rulings: [
      { item: 'criterion-1', ruling: 'waived', reason: 'the test exists' },
      { item: 'scope', ruling: 'upheld', reason: 'it is out of scope' },
    ],
  })
  const s = foldBoard([...base, ruled]).tickets.get('w/01')
  expect(s?.waived).toEqual(['criterion-1'])
  expect(s?.rulings.map((r) => [r.item, r.ruling])).toEqual([
    ['criterion-1', 'waived'],
    ['scope', 'upheld'],
  ])
  expect(refusal(foldBoard([...base, ruled]), ruled)).toContain('settled once')
  expect(refusal(foldBoard(base), ev('board:ruled', { id: 'w/01', rulings: [{ item: 'x', ruling: 'maybe', reason: 'r' }] }))).toContain(
    'waived or upheld',
  )
  expect(refusal(foldBoard(base), ev('board:ruled', { id: 'w/01', rulings: [] }))).toContain('waived or upheld')
})

test('a block keeps the question and counts, and the next build clears the question but not the count', () => {
  const blocked = ev('board:arbiter-blocked', { id: 'w/01', question: 'Which account?', why: 'it does not exist' })
  const s = foldBoard([...base, blocked]).tickets.get('w/01')
  expect(s).toMatchObject({ question: 'Which account?', blocks: 1 })
  expect(foldBoard([...base, blocked, start]).tickets.get('w/01')).toMatchObject({ blocks: 1 })
  expect(foldBoard([...base, blocked, start]).tickets.get('w/01')?.question).toBeUndefined()
  expect(refusal(foldBoard(base), ev('board:arbiter-blocked', { id: 'w/01', question: 'q' }))).toContain('why no option')
})

test('the grader advice is kept on the ticket with its pass', () => {
  const s = foldBoard([...base, ev('board:advised', { id: 'w/01', pass: 2, gap: 'The sort order.' })]).tickets.get('w/01')
  expect(s?.advice).toEqual([{ pass: 2, gap: 'The sort order.' }])
  expect(refusal(foldBoard(base), ev('board:advised', { id: 'w/01', pass: 0, gap: 'g' }))).toContain('advice names its pass')
})
