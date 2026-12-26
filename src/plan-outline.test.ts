import { describe, expect, test } from 'bun:test'
import {
  batchCites,
  batches,
  composeTicket,
  outlineHeader,
  outlineText,
  parseOutline,
  orderEdges,
  parseReview,
  rewritePartners,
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
    expect(parseReview(text, new Set([4, 5, 11]))).toEqual({
      conflicts: [{ tickets: [4, 11], finding: '04 takes an id, 11 passes a title' }],
      order: [],
    })
    expect(parseReview('[]', new Set([1]))).toEqual({ conflicts: [], order: [] })
    expect(parseReview('No conflicts found.', new Set([1]))).toBe('the reviewer gave no JSON array')
  })

  test('reads a missing order edge strictly, and drops a malformed one without losing the rest (#plan-tickets-review-order)', () => {
    const text = JSON.stringify([
      { ticket: 46, needs: 42, finding: '46 applies the budget rules 42 builds' },
      { ticket: '46', needs: 42, finding: 'a string number' },
      { ticket: 46.5, needs: 42, finding: 'not an integer' },
      { ticket: 46, needs: 99, finding: 'unknown ticket' },
      { ticket: 46, needs: 46, finding: 'itself' },
      { ticket: 46, needs: 42 },
      { ticket: 46, needs: 42, finding: 'both kinds', tickets: [42, 46] },
      null,
      { tickets: [42, 46], finding: 'both build the budget' },
    ])
    expect(parseReview(text, new Set([42, 46]))).toEqual({
      conflicts: [{ tickets: [42, 46], finding: 'both build the budget' }],
      order: [{ ticket: 46, needs: 42, finding: '46 applies the budget rules 42 builds' }],
    })
  })

  test('a rewritten ticket is read again beside every other ticket its findings name', () => {
    const out = rewritePartners([
      { tickets: [11, 4], finding: 'argument form' },
      { tickets: [7], finding: 'does more than its line' },
      { tickets: [4, 7, 9], finding: 'all build the list' },
    ])
    expect([...out.entries()]).toEqual([
      [11, [4]],
      [7, [4, 9]],
      [9, [4, 7]],
    ])
  })

  test('the program adds a missing order edge, skips one the order already holds, and refuses a cycle (#plan-tickets-review-order)', () => {
    const tickets = [
      { num: 1, blockedBy: [] },
      { num: 2, blockedBy: [1] },
      { num: 3, blockedBy: [2] },
      { num: 4, blockedBy: [] },
    ]
    const out = orderEdges(tickets, [
      { ticket: 4, needs: 1, finding: '04 lists what 01 stores' },
      { ticket: 3, needs: 1, finding: 'already through 02' },
      { ticket: 1, needs: 4, finding: '01 uses the list of 04' },
      { ticket: 4, needs: 9, finding: 'no such ticket' },
    ])
    expect(out.added).toEqual([{ ticket: 4, needs: 1, finding: '04 lists what 01 stores' }])
    expect(out.refused).toEqual([
      'ticket 01 uses what ticket 04 builds (01 uses the list of 04), but a blocked_by on 04 would make a cycle, so it is not added.',
    ])
    // The input is not changed.
    expect(tickets[3].blockedBy).toEqual([])
  })

  test('an order edge that gives the plan a new shape problem is not added, and one under a problem the plan already has is (#plan-shape)', () => {
    // A chain of six: one more link makes it seven.
    const chain = Array.from({ length: 6 }, (_, i) => ({ num: i + 1, blockedBy: i ? [i] : [] }))
    const out = orderEdges([...chain, { num: 7, blockedBy: [] }], [{ ticket: 7, needs: 6, finding: '07 uses the export of 06' }])
    expect(out.added).toEqual([])
    expect(out.refused).toHaveLength(1)
    expect(out.refused[0]).toStartWith(
      'ticket 07 uses what ticket 06 builds (07 uses the export of 06), but a blocked_by on 06 would fail the plan',
    )
    expect(out.refused[0]).toContain('The longest chain of blocked_by holds 7 tickets')
    // Already seven deep: an edge that does not deepen it adds no new problem.
    const deep = Array.from({ length: 7 }, (_, i) => ({ num: i + 1, blockedBy: i ? [i] : [] }))
    const ok = orderEdges([...deep, { num: 8, blockedBy: [] }], [{ ticket: 8, needs: 1, finding: '08 reads what 01 writes' }])
    expect(ok.added).toHaveLength(1)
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
