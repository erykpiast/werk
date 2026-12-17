import { expect, test } from 'bun:test'
import { checkOwnTicket } from '@werk/tickets'
import { followUpTicket, scrubPaths } from './followup.ts'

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
