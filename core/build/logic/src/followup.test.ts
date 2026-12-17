import { expect, test } from 'bun:test'
import { checkOwnTicket } from '@werk/tickets'
import { cutPaths, followUpTicket, gapFollowUpTicket, scrubPaths } from './followup.ts'

const input = {
  ticket: 'w/01',
  title: 'One',
  cites: ['a-card', 'b-card'],
  touches: ['board', 'cli'],
  checks: [
    { name: 'test', tail: 'error at core/program/src/run.ts:12\nexpected 1, got 2' },
    { name: 'lint', tail: 'bad style in /tmp/x/file.ts' },
  ],
}

test('the follow-up names each red check with its tail, cites what the merged ticket cites, and its own checks are the red ones', () => {
  const text = followUpTicket(input)
  expect(text).toContain('title: Make test and lint green after the merge of w/01')
  expect(text).toContain('cites: a-card, b-card')
  expect(text).toContain('touches: board, cli')
  expect(text).toContain('The check `make test` was red:')
  expect(text).toContain('expected 1, got 2')
  expect(text).toContain('## Checks\n\n- `make test`\n- `make lint`')
  expect(text).toContain('- [ ] `make lint` is green on the main line.')
})

test('the follow-up passes the own checks of a ticket: it waits on nothing and names no file path', () => {
  expect(checkOwnTicket('09-follow-up.md', followUpTicket(input))).toEqual([])
  const one = followUpTicket({ ...input, checks: [{ name: 'test', tail: 'see ./a/b/c.ts' }] })
  expect(one).toContain('one was red')
  expect(checkOwnTicket('09-follow-up.md', one)).toEqual([])
})

test('a path in a tail becomes a marker, and a long tail keeps its end', () => {
  expect(scrubPaths('open core/a/b.ts now\nplain words')).toBe('open <path> now\nplain words')
  const long = followUpTicket({ ...input, checks: [{ name: 'test', tail: `${'x '.repeat(500)}THE END` }] })
  expect(long).toContain('THE END')
  expect(long.length).toBeLessThan(2000)
})

const gaps = [
  { item: 'card:a-card', gap: 'The diff does X differently in core/build/logic/src/grade.ts:12, see also `core/program/src/worker/builder.ts`.' },
  { item: 'card:b-card', gap: 'No test\nnames the case.' },
]
const gapInput = { ticket: 'w/01', title: 'One', number: 1, touches: ['board', 'cli'], checks: ['test', 'lint'], gaps }

test('a gap follow-up cites the cards of the gaps, quotes each gap, waits on the merged ticket and has its checks', () => {
  const text = gapFollowUpTicket(gapInput)
  expect(text).toContain('cites: a-card, b-card')
  expect(text).toContain('blocked_by: 1')
  expect(text).toContain('- #b-card: No test names the case.')
  expect(text).toContain('- [ ] The gap that the grader named for #a-card is closed.')
  expect(text).toContain('## Checks\n\n- `make test`\n- `make lint`')
})

test('a quoted gap keeps only the file name of a path, and no line number', () => {
  const text = gapFollowUpTicket(gapInput)
  expect(text).toContain('differently in grade.ts, see also `builder.ts`.')
  expect(text).not.toContain('core/build')
  expect(cutPaths('a/b/c.ts:12:3 and ./x/y.json, ok', true)).toBe('c.ts and y.json, ok')
  expect(cutPaths('a/b/c.ts:12', false)).toBe('c')
})

test('a gap follow-up with the extension dropped passes the own checks of a ticket, and one with it kept does not', () => {
  expect(checkOwnTicket('02-follow-up.md', gapFollowUpTicket({ ...gapInput, keepExtension: false }))).toEqual([])
  expect(checkOwnTicket('02-follow-up.md', gapFollowUpTicket(gapInput)).map((failure) => failure.check)).toEqual(['paths'])
})
