import { expect, test } from 'bun:test'
import { subtreeOf, uncitedCards, watchTickets } from './watch.ts'

const base = {
  logPath: '/p/.werk/log.jsonl',
  boardPath: '/p/.werk/board.jsonl',
  cards: 7,
  running: new Set<string>(),
}
const retitle = { type: 'map:retitled', id: 'a' }
const note = { type: 'map:noted', id: 'a' }
const ticket = (over: Partial<{ id: string; column: string; reason: string; cites: Record<string, number>; archived: unknown }> = {}) => ({
  id: 'app/01',
  column: 'ready',
  reason: '',
  cites: { a: 1 },
  ...over,
})

test('a change after the recorded version marks the ticket, with a reason that names the card and the kind of change, and the log it read', () => {
  const marks = watchTickets({ ...base, events: [{ type: 'map:x' }, retitle, note], tickets: [ticket()] })
  expect(marks).toEqual([
    {
      id: 'app/01',
      reason: 'cited card changed: #a retitled',
      changes: [{ card: 'a', kinds: ['retitled'] }],
      source: { path: '/p/.werk/log.jsonl', events: 3, cards: 7 },
    },
  ])
})

test('a note, an unchanged card and a change at or before the recorded version mark nothing', () => {
  expect(watchTickets({ ...base, events: [{ type: 'map:x' }, note], tickets: [ticket()] })).toEqual([])
  expect(watchTickets({ ...base, events: [{ type: 'map:x' }, retitle], tickets: [ticket({ cites: { a: 2 } })] })).toEqual([])
})

test('a ticket already blocked for the same reason is not marked twice, and one blocked for another reason is', () => {
  const events = [{ type: 'map:x' }, retitle]
  const same = ticket({ column: 'blocked', reason: 'cited card changed: #a retitled' })
  expect(watchTickets({ ...base, events, tickets: [same] })).toEqual([])
  expect(watchTickets({ ...base, events, tickets: [{ ...same, reason: 'waits' }] })).toHaveLength(1)
})

test('only an open ticket that is not archived is marked', () => {
  const events = [{ type: 'map:x' }, retitle]
  const tickets = ['building', 'merging', 'done'].map((column) => ticket({ column })).concat(ticket({ archived: { by: 'x' } }))
  expect(watchTickets({ ...base, events, tickets })).toEqual([])
})

test('a ticket of a subtree with a run in progress is not marked', () => {
  const events = [{ type: 'map:x' }, retitle]
  expect(watchTickets({ ...base, events, tickets: [ticket()], running: new Set(['app']) })).toEqual([])
  expect(watchTickets({ ...base, events, tickets: [ticket()], running: new Set(['other']) })).toHaveLength(1)
})

test('a log with no board in its folder is no source for the tickets', () => {
  const events = [{ type: 'map:x' }, retitle]
  expect(watchTickets({ ...base, logPath: '/scratch/log.jsonl', events, tickets: [ticket()] })).toEqual([])
})

test('the reason names every changed card, each with its kinds', () => {
  const events = [{ type: 'map:x' }, retitle, { type: 'map:status-set', id: 'a' }, { type: 'map:removed', id: 'b' }]
  const [mark] = watchTickets({ ...base, events, tickets: [ticket({ cites: { a: 1, b: 0 } })] })
  expect(mark?.reason).toBe('cited card changed: #a retitled, status changed; #b removed')
})

test('the subtree of a ticket is the part before the slash, and the uncited cards are those no open ticket cites', () => {
  expect(subtreeOf('app/01')).toBe('app')
  expect(uncitedCards(['a', 'b', 'c'], [{ cites: { a: 1 } }, { cites: { b: 1 }, archived: {} }])).toEqual(['b', 'c'])
})
