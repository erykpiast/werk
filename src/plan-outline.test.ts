import { describe, expect, test } from 'bun:test'
import {
  batchCites,
  batches,
  composeTicket,
  outlineHeader,
  outlineText,
  parseOutline,
  parseReview,
  rewrites,
  stubTicket,
} from './plan-outline.ts'
import type { OutlineEntry } from './plan-outline.ts'
import { checkTicketFile, parseTicket } from './ticket.ts'

const entry = (num: number, more: Partial<OutlineEntry> = {}): OutlineEntry => ({
  num,
  title: `T${num}`,
  cites: ['root'],
  blockedBy: [],
  stories: [1],
  touches: ['list'],
  delivers: `ticket ${num} works`,
  ...more,
})

describe('the ticket outline (#plan-tickets-outline)', () => {
  test('reads the outline in number order, with every header field', () => {
    const text = JSON.stringify([
      { num: 2, title: 'Add', cites: ['#kid'], blocked_by: [1], stories: [2], touches: ['store'], delivers: 'An item can be added.' },
      { num: 1, title: ' List ', cites: ['root'], blocked_by: [], stories: [1], touches: ['list'], delivers: 'Items are listed.' },
    ])
    expect(parseOutline(text)).toEqual([
      { num: 1, title: 'List', cites: ['root'], blockedBy: [], stories: [1], touches: ['list'], delivers: 'Items are listed.' },
      { num: 2, title: 'Add', cites: ['kid'], blockedBy: [1], stories: [2], touches: ['store'], delivers: 'An item can be added.' },
    ])
  })

  test('a missing field is empty, not an error', () => {
    expect(parseOutline('[{"num": 3, "title": "Bare"}]')).toEqual([
      { num: 3, title: 'Bare', cites: [], blockedBy: [], stories: [], touches: [], delivers: '' },
    ])
  })

  test('an outline it cannot use says why', () => {
    expect(parseOutline('[{"num": 1,')).toStartWith('the outline is not valid JSON')
    expect(parseOutline('{}')).toBe('the outline is not a JSON array')
    expect(parseOutline('[]')).toBe('the outline holds no ticket')
    expect(parseOutline('[{"title": "x"}]')).toBe('outline entry 1 has no ticket number')
    expect(parseOutline('[{"num": 4}]')).toBe('outline entry 04 has no title')
    expect(parseOutline('[{"num": 1, "title": "a"}, {"num": 1, "title": "b"}]')).toBe('the outline holds ticket 01 twice')
  })

  test('the header lines come from the outline, and a stub of the outline line passes the ticket checks', () => {
    const e = entry(2, { blockedBy: [1], stories: [1, 2] })
    expect(outlineHeader(e)).toBe('title: T2\ncites: root\nblocked_by: 01\nstories: 1, 2\ntouches: list')
    const { ticket, checks } = checkTicketFile('02.md', stubTicket(e))
    expect(checks.filter((c) => !c.ok)).toEqual([])
    expect(ticket).toMatchObject({ num: 2, blockedBy: [1], stories: [1, 2], whatToBuild: 'ticket 2 works' })
  })

  test('a ticket file is the outline header over the body sections, whatever the body put above them', () => {
    const body = 'title: Something else\nblocked_by: 07\n\n## What to build\n\nIt lists.\n\n## Acceptance criteria\n\n- [ ] A list shows.\n'
    const text = composeTicket(entry(1), body)
    expect(text).toStartWith('title: T1\ncites: root\nblocked_by: \n')
    expect(text).not.toContain('Something else')
    expect(parseTicket('01.md', text)).toMatchObject({
      title: 'T1',
      blockedBy: [],
      whatToBuild: 'It lists.',
      acceptance: ['A list shows.'],
    })
    expect(composeTicket(entry(1), 'no sections at all')).toBe(`${outlineHeader(entry(1))}\n\n\n`)
  })

  test('the outline text gives every ticket one line, with what it delivers', () => {
    expect(outlineText([entry(1), entry(2, { blockedBy: [1], delivers: '', cites: [], touches: [] })])).toBe(
      '- 01 T1 — delivers: ticket 1 works; cites root; blocked_by (none); touches list\n- 02 T2 — delivers: (not said); cites (none); blocked_by 01; touches (none)',
    )
  })

  test('batches keep outline order, and a batch reads only the cards its tickets cite', () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(batches(Array.from({ length: 13 }, (_, i) => i)).map((b) => b.length)).toEqual([6, 6, 1])
    expect(batchCites([entry(1, { cites: ['a', 'b'] }), entry(2, { cites: ['b', 'c'] })])).toEqual(['a', 'b', 'c'])
  })
})

describe('the ticket review (#plan-tickets-review)', () => {
  test('reads the findings, and drops a ticket number the outline does not hold', () => {
    const text =
      'Two conflicts:\n```json\n[{"tickets": [4, 11, 99], "finding": "04 takes an id, 11 passes a title"}, {"tickets": [99], "finding": "gone"}, {"tickets": [5]}]\n```'
    expect(parseReview(text, new Set([4, 5, 11]))).toEqual([{ tickets: [4, 11], finding: '04 takes an id, 11 passes a title' }])
    expect(parseReview('[]', new Set([1]))).toEqual([])
    expect(parseReview('No conflicts found.', new Set([1]))).toBe('the reviewer gave no JSON array')
  })

  test('of the tickets one finding names, the earliest stands; a lone ticket is rewritten', () => {
    const out = rewrites([
      { tickets: [11, 4], finding: 'argument form' },
      { tickets: [7], finding: 'does more than its line' },
      { tickets: [4, 7], finding: 'both build the list' },
    ])
    expect([...out.entries()]).toEqual([
      [11, ['argument form']],
      [7, ['does more than its line', 'both build the list']],
    ])
  })
})
