import { describe, expect, test } from 'bun:test'
import type { BoardEvent } from './events.ts'
import { boardView, foldBoard, refusal } from './fold.ts'

const at = '2026-01-01T00:00:00Z'
const ev = (type: string, fields: Record<string, unknown>, actor = 'agent'): BoardEvent => ({ type, at, actor, ...fields })
const planned = (id: string, title = 't', blockedBy: string[] = []) => ev('board:planned', { id, title, blockedBy })
const moved = (id: string, to: string, maker = 'agent', reason = 'because') => ev('board:moved', { id, to, maker, reason })

test('a planned ticket starts ready, or blocked while a blocker is open', () => {
  const s = foldBoard([planned('w/01'), planned('w/02', 'two', ['w/01'])])
  expect(s.tickets.get('w/01')?.column).toBe('ready')
  expect(s.tickets.get('w/02')).toMatchObject({ column: 'blocked', reason: 'waits for w/01' })
  expect(s.order).toEqual(['w/01', 'w/02'])
})

test('a line of an unknown type is passed over and kept out of the set-aside list', () => {
  const s = foldBoard([ev('board:built', { id: 'w/01' }), planned('w/01')])
  expect(s.passedOver).toBe(1)
  expect(s.setAside).toEqual([])
})

test('a malformed planned event is set aside with its line number', () => {
  const s = foldBoard([
    planned('w/01'),
    ev('board:planned', { id: 'nope', title: 'x', blockedBy: [] }),
    ev('board:planned', { id: 'w/02', title: '', blockedBy: [] }),
    ev('board:planned', { id: 'w/03', title: 'x', blockedBy: 'no' }),
  ])
  expect(s.setAside.map((a) => a.line)).toEqual([2, 3, 4])
  expect(s.tickets.size).toBe(1)
})

test('a replan of a ready ticket changes its title and keeps its column; of a blocked one it keeps the reason', () => {
  const s = foldBoard([planned('w/01', 'old'), planned('w/02', 'b', ['w/01']), planned('w/01', 'new'), planned('w/02', 'b2', [])])
  expect(s.tickets.get('w/01')).toMatchObject({ title: 'new', column: 'ready' })
  expect(s.tickets.get('w/02')).toMatchObject({ title: 'b2', column: 'blocked', blockedBy: [], reason: 'waits for w/01' })
  expect(s.order).toEqual(['w/01', 'w/02'])
})

test('a replan keeps the archive state', () => {
  const s = foldBoard([planned('w/01'), ev('board:archived', { id: 'w/01', reason: 'r' }, 'plan'), planned('w/01', 'new')])
  expect(s.tickets.get('w/01')).toMatchObject({ title: 'new', archived: { by: 'plan', reason: 'r' } })
})

test('a replan of a done ticket is set aside and named', () => {
  const s = foldBoard([
    planned('w/01'),
    moved('w/01', 'building', 'trigger'),
    moved('w/01', 'merging', 'builder-loop'),
    moved('w/01', 'done', 'merge-loop'),
    planned('w/01', 'new'),
  ])
  expect(s.tickets.get('w/01')?.title).toBe('t')
  expect(s.setAside).toEqual([{ line: 5, type: 'board:planned', id: 'w/01', why: expect.stringContaining('is in done') }])
})

test('the move table decides by maker, and a done ticket never moves', () => {
  const s = foldBoard([
    planned('w/01'),
    moved('w/01', 'building', 'agent'),
    moved('w/01', 'building', 'trigger'),
    moved('w/01', 'ready', 'builder-loop'),
    moved('w/01', 'done', 'merge-loop'),
  ])
  expect(s.tickets.get('w/01')?.column).toBe('ready')
  expect(s.setAside.map((a) => a.line)).toEqual([2, 5])
  const done = foldBoard([
    planned('w/01'),
    moved('w/01', 'building', 'trigger'),
    moved('w/01', 'merging', 'builder-loop'),
    moved('w/01', 'done', 'merge-loop'),
    moved('w/01', 'ready', 'merge-loop'),
  ])
  expect(done.setAside[0]?.why).toContain('never moves')
})

test('a move by an agent needs a reason, a move by a loop does not', () => {
  const s = foldBoard([
    planned('w/01'),
    moved('w/01', 'blocked', 'agent', '  '),
    moved('w/01', 'building', 'trigger', ''),
    moved('w/01', 'blocked', 'builder-loop', ''),
  ])
  expect(s.setAside.map((a) => a.line)).toEqual([2])
  expect(s.tickets.get('w/01')?.column).toBe('blocked')
})

test('a move with no column, no maker, or no ticket is set aside', () => {
  const s = foldBoard([
    planned('w/01'),
    moved('w/01', 'nowhere'),
    ev('board:moved', { id: 'w/01', to: 'blocked', reason: 'r' }),
    moved('w/09', 'ready'),
    ev('board:moved', { to: 'ready', maker: 'agent', reason: 'r' }),
  ])
  expect(s.setAside).toHaveLength(4)
})

test('an archived ticket keeps its column, shows who and why, and does not move until restored', () => {
  const s = foldBoard([planned('w/01'), ev('board:archived', { id: 'w/01', reason: 'stale' }, 'eryk'), moved('w/01', 'blocked')])
  expect(s.tickets.get('w/01')).toMatchObject({ column: 'ready', archived: { by: 'eryk', reason: 'stale' } })
  expect(s.setAside[0]?.why).toContain('archived')
  const back = foldBoard([
    planned('w/01'),
    ev('board:archived', { id: 'w/01', reason: 'stale' }),
    ev('board:restored', { id: 'w/01', reason: 'again' }),
  ])
  expect(back.tickets.get('w/01')?.archived).toBeUndefined()
  expect(back.tickets.get('w/01')?.column).toBe('ready')
})

test('archive refuses a second archive, a merging ticket, an empty reason, and a restore refuses an unarchived ticket', () => {
  const base = [planned('w/01'), moved('w/01', 'building', 'trigger'), moved('w/01', 'merging', 'builder-loop')]
  const s = foldBoard([...base, ev('board:archived', { id: 'w/01', reason: 'r' }), ev('board:restored', { id: 'w/01', reason: 'r' })])
  expect(s.setAside.map((a) => a.type)).toEqual(['board:archived', 'board:restored'])
  const t = foldBoard([
    planned('w/02'),
    ev('board:archived', { id: 'w/02', reason: '' }),
    ev('board:archived', { id: 'w/02', reason: 'r' }),
    ev('board:archived', { id: 'w/02', reason: 'r' }),
    ev('board:restored', { id: 'w/02', reason: ' ' }),
  ])
  expect(t.setAside.map((a) => a.line)).toEqual([2, 4, 5])
})

test('the latest target record is the target', () => {
  expect(foldBoard([ev('board:target-set', { path: '/a' }), ev('board:target-set', { path: '/b' })]).target).toBe('/b')
  expect(foldBoard([ev('board:target-set', { path: '' })]).setAside).toHaveLength(1)
})

test('a write is checked against the folded board by the same rule as the fold', () => {
  const s = foldBoard([planned('w/01')])
  expect(refusal(s, moved('w/01', 'building'))).toContain('no move')
  expect(refusal(s, moved('w/01', 'blocked'))).toBeUndefined()
  expect(refusal(s, ev('board:unknown', {}))).toContain('no rule')
})

test('the view lists tickets in plan order with the target', () => {
  const view = boardView(foldBoard([planned('w/02'), planned('w/01'), ev('board:target-set', { path: '/r' })]))
  expect(view.tickets.map((t) => t.id)).toEqual(['w/02', 'w/01'])
  expect(view.target).toBe('/r')
  expect(boardView(foldBoard([])).target).toBeNull()
})

describe('a planned ticket with cites, touches and a block reason', () => {
  const planned = (over: Record<string, unknown> = {}) => ({
    type: 'board:planned',
    at: 't',
    actor: 'plan',
    id: 'w/01',
    title: 'One',
    blockedBy: [],
    ...over,
  })
  test('keeps the touches and the cited versions, and a replan replaces them', () => {
    const state = foldBoard([planned({ touches: ['board'], cites: { a: 3 } }), planned({ title: 'Two', touches: ['map'], cites: { a: 5 } })])
    expect(state.tickets.get('w/01')).toMatchObject({ title: 'Two', touches: ['map'], cites: { a: 5 }, column: 'ready' })
  })
  test('defaults to no touches and no versions', () => {
    expect(foldBoard([planned()]).tickets.get('w/01')).toMatchObject({ touches: [], cites: {} })
  })
  test('a block reason starts a new ticket in blocked with that reason, and a replan ignores it', () => {
    const state = foldBoard([planned({ blockedReason: 'blocked-by: x' }), planned({ title: 'Two', blockedReason: 'other' })])
    expect(state.tickets.get('w/01')).toMatchObject({ column: 'blocked', reason: 'blocked-by: x', title: 'Two' })
  })
  test('refuses touches that are not names and versions that are not numbers', () => {
    const state = foldBoard([planned({ touches: [1] }), planned({ cites: { a: -1 } }), planned({ cites: [] })])
    expect(state.tickets.size).toBe(0)
    expect(state.setAside.map((line) => line.why)).toEqual([
      'touches is a list of module names',
      'cites maps each card id to a version number',
      'cites maps each card id to a version number',
    ])
  })
})

describe('a mark from a changed cited card', () => {
  const log = { path: '/p/.werk/log.jsonl', events: 9, cards: 4 }
  const changes = [{ card: 'a', kinds: ['retitled'] }]
  const marked = (id = 'w/01') => ev('board:marked', { id, reason: 'cited card changed: #a retitled', changes, log }, 'watch')

  test('moves a ready ticket to blocked with the reason, and keeps the log it read', () => {
    const s = foldBoard([planned('w/01'), marked()])
    expect(s.tickets.get('w/01')).toMatchObject({ column: 'blocked', reason: 'cited card changed: #a retitled', marked: { changes, log } })
  })

  test('is refused for a ticket that is not open, is archived, or has an incomplete mark', () => {
    const s = foldBoard([
      planned('w/01'),
      moved('w/01', 'building', 'trigger'),
      marked(),
      ev('board:marked', { id: 'w/09', reason: 'r', changes, log }),
    ])
    expect(s.setAside.map((a) => a.why)[0]).toContain('only a ready or blocked ticket is marked')
    const bad = foldBoard([
      planned('w/01'),
      ev('board:marked', { id: 'w/01', reason: '', changes, log }),
      ev('board:marked', { id: 'w/01', reason: 'r', changes: [], log }),
      ev('board:marked', { id: 'w/01', reason: 'r', changes, log: { path: 'p' } }),
    ])
    expect(bad.setAside).toHaveLength(3)
    const archived = foldBoard([planned('w/01'), ev('board:archived', { id: 'w/01', reason: 'x' }), marked()])
    expect(archived.setAside[0]?.why).toContain('archived')
  })

  test('cannot be moved back to ready, and a replan clears it', () => {
    const s = foldBoard([planned('w/01'), marked(), moved('w/01', 'ready', 'agent', 'fine')])
    expect(s.setAside[0]?.why).toContain('changed cited card')
    expect(s.tickets.get('w/01')?.column).toBe('blocked')
    const replanned = foldBoard([planned('w/01'), marked(), planned('w/01'), moved('w/01', 'ready', 'agent', 'fine')])
    expect(replanned.tickets.get('w/01')).toMatchObject({ column: 'ready', reason: 'fine' })
    expect(replanned.tickets.get('w/01')?.marked).toBeUndefined()
  })

  test('a re-run cards-cited check is a report that changes no ticket', () => {
    const s = foldBoard([
      planned('w/01'),
      ev('board:cards-rechecked', { subtree: 'w', card: 'b', missing: ['b'] }),
      ev('board:cards-rechecked', { subtree: '', missing: [] }),
    ])
    expect(s.tickets.get('w/01')?.column).toBe('ready')
    expect(s.setAside).toHaveLength(1)
  })
})

describe('reordering ready tickets', () => {
  const three = [planned('w/01'), planned('w/02'), planned('w/03')]
  const order = (events: BoardEvent[]) => foldBoard(events).order

  test('a ticket goes before another ready ticket, or to the end with none named', () => {
    expect(order([...three, ev('board:reordered', { id: 'w/03', before: 'w/01' })])).toEqual(['w/03', 'w/01', 'w/02'])
    expect(order([...three, ev('board:reordered', { id: 'w/01' })])).toEqual(['w/02', 'w/03', 'w/01'])
  })

  test('the reorder shows in the board view order', () => {
    const state = foldBoard([...three, ev('board:reordered', { id: 'w/02', before: 'w/01' })])
    expect(boardView(state).tickets.map((t) => t.id)).toEqual(['w/02', 'w/01', 'w/03'])
  })

  test('only ready tickets take part, and a refused reorder changes nothing', () => {
    const blocked = [...three, moved('w/02', 'blocked')]
    const reasons = [
      refusal(foldBoard(blocked), ev('board:reordered', { id: 'w/02' })),
      refusal(foldBoard(blocked), ev('board:reordered', { id: 'w/01', before: 'w/02' })),
      refusal(foldBoard(three), ev('board:reordered', { id: 'w/01', before: 'w/01' })),
      refusal(foldBoard(three), ev('board:reordered', { id: 'w/01', before: 'w/09' })),
      refusal(foldBoard(three), ev('board:reordered', { id: 'w/09' })),
      refusal(foldBoard(three), ev('board:reordered', { id: 'w/01', before: 4 })),
    ]
    expect(reasons.map((r) => r !== undefined)).toEqual([true, true, true, true, true, true])
    expect(order([...blocked, ev('board:reordered', { id: 'w/01', before: 'w/02' })])).toEqual(['w/01', 'w/02', 'w/03'])
  })

  test('an archived ticket does not move', () => {
    const archived = foldBoard([...three, ev('board:archived', { id: 'w/01', reason: 'r' })])
    expect(refusal(archived, ev('board:reordered', { id: 'w/01' }))).toContain('only a ready ticket')
    expect(refusal(archived, ev('board:reordered', { id: 'w/02', before: 'w/01' }))).toContain('not a ready ticket')
  })
})
