import { expect, test } from 'bun:test'
import type { Ticket } from '@werk/board'
import { plan, sharesModule, startable, unblocked } from './schedule.ts'

const t = (n: number, fields: Partial<Ticket> = {}, subtree = 'w'): Ticket => ({
  id: `${subtree}/${String(n).padStart(2, '0')}`,
  title: `T${n}`,
  blockedBy: [],
  touches: [],
  cites: {},
  column: 'ready',
  reason: '',
  builds: 0,
  passes: 0,
  cost: 0,
  spent: 0,
  free: 0,
  cap: 5,
  fingerprints: [],
  repeat: 0,
  masked: [],
  rulings: [],
  waived: [],
  blocks: 0,
  advice: [],
  ...fields,
})

test('a ready ticket with every blocker merged starts, in plan order, and a ticket whose blocker is not done waits', () => {
  const tickets = [t(1, { column: 'done' }), t(2, { blockedBy: ['w/03'] }), t(3), t(4, { blockedBy: ['w/01'] })]
  expect(startable(tickets, 'w', 5)).toEqual(['w/03', 'w/04'])
  expect(startable(tickets, 'w', 1)).toEqual(['w/03'])
})

test('a ticket that was built before starts first, and the cap counts the tickets that build now', () => {
  const tickets = [t(1), t(2, { builds: 1 })]
  expect(startable(tickets, 'w', 1)).toEqual(['w/02'])
  expect(startable([t(1), t(2, { column: 'building' })], 'w', 1)).toEqual([])
  expect(startable([t(1), t(2, { column: 'building' })], 'w', 2)).toEqual(['w/01'])
})

test('two tickets that touch one module build together only by name: trimmed and in lower case', () => {
  expect(sharesModule(t(1, { touches: [' Board '] }), t(2, { touches: ['board'] }))).toBe(true)
  expect(sharesModule(t(1, { touches: ['a'] }), t(2, { touches: ['b'] }))).toBe(false)
  const tickets = [t(1, { touches: ['board'] }), t(2, { touches: ['Board'] }), t(3, { touches: ['cli'] })]
  expect(startable(tickets, 'w', 3)).toEqual(['w/01', 'w/03'])
})

test("a ticket of another subtree and an archived ticket are not this loop's", () => {
  const tickets = [t(1, {}, 'other'), t(2, { archived: { by: 'x', reason: 'r' } }), t(3)]
  expect(startable(tickets, 'w')).toEqual(['w/03'])
  expect(unblocked([t(1, { column: 'done' }), t(2, { column: 'blocked', reason: 'waits for w/01', blockedBy: ['w/01'] }, 'other')], 'w')).toEqual([])
})

test('a blocked ticket that only waits moves to ready once every blocker is done, and a stuck or checked ticket stays', () => {
  const tickets = [
    t(1, { column: 'done' }),
    t(2, { column: 'blocked', reason: 'waits for w/01', blockedBy: ['w/01'] }),
    t(3, { column: 'blocked', reason: 'stuck: the retry cap', blockedBy: ['w/01'] }),
    t(4, { column: 'blocked', reason: 'waits for w/05', blockedBy: ['w/05'] }),
    t(5),
  ]
  expect(unblocked(tickets, 'w')).toEqual(['w/02'])
})

const none = new Set<string>()
const ids = (...list: string[]) => new Set(list)

test('three tickets with distinct touches start at once, and a fourth that shares a module with a running one waits', () => {
  const distinct = [t(1, { touches: ['a'] }), t(2, { touches: ['b'] }), t(3, { touches: ['c'] }), t(4, { touches: ['a'] })]
  expect(startable(distinct, 'w')).toEqual(['w/01', 'w/02', 'w/03'])
  const running = [
    t(1, { column: 'building', touches: ['a'] }),
    t(2, { column: 'building', touches: ['b'] }),
    t(3, { touches: ['a'] }),
    t(4, { touches: ['d'] }),
  ]
  expect(startable(running, 'w')).toEqual(['w/04'])
  const full = [
    t(1, { column: 'building', touches: ['a'] }),
    t(2, { column: 'building', touches: ['b'] }),
    t(3, { column: 'building', touches: ['c'] }),
    t(4),
  ]
  expect(startable(full, 'w')).toEqual([])
})

test('the loop merges before it builds, builds the next startable tickets, and ends when nothing can start or merge', () => {
  expect(plan([t(1, { column: 'merging' }), t(2)], 'w', none, none, none)).toEqual({ merge: 'w/01', build: [], refuse: [], end: false })
  expect(plan([t(1, { column: 'done' }), t(2)], 'w', none, none, none)).toEqual({ build: ['w/02'], refuse: [], end: false })
  expect(
    plan(
      [t(1, { column: 'blocked', reason: 'stuck: cap' }), t(2, { column: 'blocked', blockedBy: ['w/01'], reason: 'waits for w/01' })],
      'w',
      none,
      none,
      none,
    ),
  ).toEqual({ build: [], refuse: [], end: true })
  expect(plan([], 'w', none, none, none).end).toBe(true)
  expect(plan([t(1, { column: 'building', archived: { by: 'x', reason: 'r' } }), t(2)], 'w', none, none, none).build).toEqual(['w/02'])
})

test('a ticket that came back from the merge queue builds again, and one that came back green from a conflict merges before the others', () => {
  const back = [t(1, { column: 'building' }), t(2)]
  expect(plan(back, 'w', none, ids('w/01'), none).build).toEqual(['w/01', 'w/02'])
  const waiting = [t(1, { column: 'merging' }), t(2, { column: 'merging' })]
  expect(plan(waiting, 'w', none, none, none).merge).toBe('w/01')
  expect(plan(waiting, 'w', none, none, ids('w/02')).merge).toBe('w/02')
})

test('a build that runs keeps the run open, and a ticket that a person triggered starts through the same cap and module rule', () => {
  const live = [t(1, { column: 'building', touches: ['a'] }), t(2, { column: 'building', touches: ['b'] }), t(3)]
  expect(plan(live, 'w', ids('w/01'), none, none).build).toEqual(['w/02', 'w/03'])
  expect(plan([t(1, { column: 'building' })], 'w', ids('w/01'), none, none).end).toBe(false)
  const clash = [t(1, { column: 'building', touches: ['a'] }), t(2, { column: 'building', touches: ['A'] })]
  expect(plan(clash, 'w', ids('w/01'), none, none)).toMatchObject({ build: [], refuse: ['w/02'] })
  const full = [1, 2, 3, 4].map((n) => t(n, { column: 'building', touches: [`m${n}`] }))
  expect(plan(full, 'w', ids('w/01', 'w/02', 'w/03'), none, none).refuse).toEqual(['w/04'])
})
