import { expect, test } from 'bun:test'
import type { LogEvent } from './events.ts'
import { add, decided, event, fold, link, reopen } from './events/testkit.ts'
import { amendMarked, confirmProblem, deriveMarks, fixOrder, listMarks, marksOf } from './marks.ts'

const rederive = (id: string, confirm: string[]) => event('map:rederived', { id, confirm })
const unlink = (from: string, to: string) => event('map:unlinked', { from, to, link: 'depends_on' })

/** A, then B that depends on A, then C that depends on B, and K a child of B. */
const chain = (): LogEvent[] => [...decided('a'), ...decided('b', ['a']), ...decided('c', ['b']), ...decided('k', [], { parent: 'b' })]

test('a reopen marks the next hop stale and leaves the cards two hops away clear', () => {
  const marks = deriveMarks(fold(...chain(), reopen('a', 'invalidated', 'Charging moves to usage.')))
  expect([...marks.stale]).toEqual(['b'])
  expect([...marks.paused]).toEqual([])
  expect(marks.staleTraces.get('b')).toMatchObject([
    { origin: 'a', kind: 'invalidated', why: 'Charging moves to usage.', at: '2026-01-01T00:00:00Z', link: 'depends_on', linkWhy: 'b takes a' },
  ])
})

test('a reopen as rejected marks the same way, and a child is marked through its parent link', () => {
  const marks = deriveMarks(fold(...chain(), reopen('b', 'rejected')))
  expect([...marks.stale].sort()).toEqual(['c', 'k'])
  expect(marks.staleTraces.get('k')?.[0]).toMatchObject({ link: 'refines', linkWhy: '', kind: 'rejected' })
})

test('a card linked after the reopen carries no mark and waits', () => {
  const state = fold(
    ...chain(),
    reopen('a'),
    ...decided('n'),
    add('m'),
    link('m', 'a', 'depends_on', 'm takes a'),
    event('map:accepted', { id: 'm' }),
  )
  const marks = deriveMarks(state)
  expect(marks.stale.has('m')).toBe(false)
  expect(listMarks(state).filter((entry) => entry.kind === 'waiting')).toMatchObject([{ id: 'm', waitsOn: ['a'] }])
})

test('a link removed and made again is new, and a new reason accepted on the link keeps the link, and the review clears the mark', () => {
  const again = fold(...chain(), reopen('a'), unlink('b', 'a'), link('b', 'a', 'depends_on', 'again'))
  expect(deriveMarks(again).stale.size).toBe(0)
  const accepted = fold(
    ...chain(),
    reopen('a'),
    event('map:status-set', { id: 'a', status: 'decided' }),
    event('map:proposed', { id: 'b', reasons: [{ to: 'a', why: 'a new reason' }] }),
    event('map:accepted', { id: 'b' }),
  )
  expect(accepted.setAside).toEqual([])
  expect(accepted.links.find((l) => l.from === 'b' && l.to === 'a')?.why).toBe('a new reason')
})

test('a confirm clears the stale mark, and a change after it marks again', () => {
  const confirmed = fold(...chain(), reopen('a'), event('map:status-set', { id: 'a', status: 'decided' }), rederive('b', ['a']))
  expect(confirmed.setAside).toEqual([])
  expect(deriveMarks(confirmed).stale.size).toBe(0)
  const again = fold(...chain(), reopen('a'), event('map:status-set', { id: 'a', status: 'decided' }), rederive('b', ['a']), reopen('a'))
  expect([...deriveMarks(again).stale]).toEqual(['b'])
})

test('a postponement pauses a card two hops away, and deciding it again clears the pause', () => {
  const postponed = fold(...chain(), reopen('a', 'postponed', 'later'))
  const marks = deriveMarks(postponed)
  expect([...marks.postponed]).toEqual(['a'])
  expect([...marks.paused].sort()).toEqual(['b', 'c', 'k'])
  expect(marks.pausedTraces.get('c')).toEqual([{ origin: 'a', why: 'later', at: '2026-01-01T00:00:00Z', via: ['b'], last: 'depends_on' }])
  expect(marks.pausedTraces.get('k')?.[0]).toMatchObject({ via: ['b'], last: 'refines' })
  expect(marks.pausedTraces.get('b')?.[0]?.via).toEqual([])
  const resumed = fold(...chain(), reopen('a', 'postponed'), event('map:status-set', { id: 'a', status: 'decided' }))
  const after = deriveMarks(resumed)
  expect(after.paused.size + after.postponed.size + after.stale.size).toBe(0)
})

test('a card linked after a postponement is not paused, and a card never counts twice', () => {
  const state = fold(...chain(), ...decided('d', ['b', 'c']), reopen('a', 'postponed'), ...decided('n', ['b']))
  const marks = deriveMarks(state)
  expect(marks.paused.has('n')).toBe(false)
  expect(marks.pausedTraces.get('d')).toHaveLength(1)
})

test('a card that is stale and paused carries both traces, and a paused basis still holds', () => {
  const state = fold(...chain(), ...decided('x'), ...decided('q', ['c', 'x']), reopen('a', 'postponed'), reopen('x'))
  const marks = deriveMarks(state)
  expect(marks.stale.has('q')).toBe(true)
  expect(marks.paused.has('q')).toBe(true)
  const entries = listMarks(state).filter((entry) => entry.id === 'q')
  expect(entries.map((entry) => entry.kind)).toEqual(['stale', 'paused'])
  expect(marksOf(state, 'q')).toMatchObject({ stale: [{ origin: 'x' }], paused: [{ origin: 'a', via: ['b', 'c'] }], postponed: false })
})

test('a mark waits for a card that is decided, so an open card carries none', () => {
  const marks = deriveMarks(
    fold(...chain(), add('open1'), link('open1', 'a', 'depends_on', 'takes a'), event('map:accepted', { id: 'open1' }), reopen('a')),
  )
  expect(marks.stale.has('open1')).toBe(false)
})

test('the marks list is in fix order, with each waiting card and its basis last', () => {
  const state = fold(
    ...chain(),
    ...decided('d', ['b', 'k']),
    reopen('a'),
    reopen('b', 'rejected'),
    add('w'),
    link('w', 'b', 'depends_on', 'takes b'),
    event('map:accepted', { id: 'w' }),
  )
  const entries = listMarks(state)
  expect(entries.map((entry) => `${entry.kind}:${entry.id}`)).toEqual(['stale:c', 'stale:k', 'stale:d', 'waiting:b', 'waiting:w'])
  expect(fixOrder(state, ['d', 'k']).indexOf('k')).toBeLessThan(fixOrder(state, ['d', 'k']).indexOf('d'))
})

test('the marks list covers one card and its subtree when it is given an id', () => {
  const state = fold(...chain(), reopen('a'), reopen('b', 'rejected'))
  expect(listMarks(state, 'c').map((entry) => entry.id)).toEqual(['c'])
  expect(listMarks(state, 'what').length).toBe(listMarks(state).length)
})

test('a confirm names every older depends_on target, and the refusal prints the full command', () => {
  const state = fold(
    ...decided('a'),
    ...decided('b', ['a']),
    ...decided('d'),
    ...decided('c', ['b', 'd']),
    reopen('b'),
    event('map:status-set', { id: 'b', status: 'decided' }),
  )
  expect(confirmProblem(state, 'c', ['b', 'd'])).toBeUndefined()
  const refused = confirmProblem(state, 'c', ['b'])
  expect(refused).toContain('#c -> #d is not confirmed: c takes d')
  expect(refused).toContain('werk rederive c --confirm b,d')
  expect(confirmProblem(state, 'c', ['b', 'd', 'zz'])).toContain('#c has no depends_on link to #zz')
})

test('a confirm is refused while the basis does not hold', () => {
  const state = fold(...decided('a'), ...decided('b', ['a']), reopen('a'))
  expect(confirmProblem(state, 'b', ['a'])).toContain('the basis of #b does not hold: #a')
})

test('a link made after the newest mark needs no entry in the confirm', () => {
  const state = fold(...decided('a'), ...decided('b', ['a']), reopen('a'), event('map:status-set', { id: 'a', status: 'decided' }), ...decided('d'))
  expect(confirmProblem(state, 'b', ['a'])).toBeUndefined()
})

test('the cards an amend marked are those the latest amend of the card marked, and a reopen or an earlier amend gives none', () => {
  const amend = (id: string) => [event('map:proposed', { id, why: 'New.' }), event('map:accepted', { id })]
  expect(amendMarked(fold(...chain(), reopen('a')), 'a')).toEqual([])
  expect(amendMarked(fold(...chain(), ...amend('b')), 'b')).toEqual(['c', 'k'])
  expect(amendMarked(fold(...chain(), ...amend('b')), 'a')).toEqual([])
  // A review of c clears its mark, so the amend gives only the card that is still stale.
  expect(amendMarked(fold(...chain(), ...amend('b'), rederive('c', ['b'])), 'b')).toEqual(['k'])
  // A second amend of the same card is the one that counts.
  expect(amendMarked(fold(...chain(), ...amend('b'), rederive('c', ['b']), ...amend('b')), 'b')).toEqual(['c', 'k'])
})
