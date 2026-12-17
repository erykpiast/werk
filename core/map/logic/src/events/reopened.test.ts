import { expect, test } from 'bun:test'
import { add, asideOf, decided, event, fold, link, reopen } from './testkit.ts'

test('a reopen sets a decided card open and records an invalidated change', () => {
  const state = fold(...decided('x'), reopen('x', 'invalidated', 'Charging moves to usage.'))
  expect(state.cards.get('x')?.status).toBe('open')
  expect(state.changes).toEqual([{ id: 'x', kind: 'invalidated', why: 'Charging moves to usage.', at: '2026-01-01T00:00:00Z', line: 8 }])
  expect(fold(...decided('x'), reopen('x', 'rejected')).changes[0]?.kind).toBe('rejected')
})

test('a postponed reopen holds the card open and records no change; deciding it again ends the postponement', () => {
  const held = fold(...decided('x'), reopen('x', 'postponed', 'later'))
  expect(held.postponed.get('x')).toMatchObject({ why: 'later' })
  expect(held.changes).toEqual([])
  const resumed = fold(...decided('x'), reopen('x', 'postponed'), event('map:status-set', { id: 'x', status: 'decided' }))
  expect(resumed.setAside).toEqual([])
  expect(resumed.postponed.size).toBe(0)
  expect(resumed.cards.get('x')?.status).toBe('decided')
})

test('a postponed card is reopened again, and a later reason ends the postponement', () => {
  const state = fold(...decided('x'), reopen('x', 'postponed'), reopen('x', 'invalidated', 'wrong'))
  expect(state.postponed.size).toBe(0)
  expect(state.changes).toHaveLength(1)
  expect(fold(...decided('x'), reopen('x', 'postponed'), reopen('x', 'postponed', 'again')).postponed.get('x')?.why).toBe('again')
})

test('only a decided card or a postponed card is reopened', () => {
  expect(asideOf(add('x'), event('map:accepted', { id: 'x' }), reopen('x', 'invalidated'))[0]).toContain('only a decided card or a postponed card')
  expect(asideOf(...decided('x'), reopen('x', 'invalidated'), reopen('x', 'invalidated'))[0]).toContain('is open')
})

test('a reopen refuses a top card, a missing card, a ghost, a bad reason and a removed card', () => {
  expect(asideOf(reopen('what'))[0]).toContain('top card')
  expect(asideOf(reopen('nope'))[0]).toContain('no card #nope')
  expect(asideOf(add('x'), reopen('x'))[0]).toContain('is proposed')
  expect(asideOf(...decided('x'), reopen('x', 'later'))[0]).toContain('postponed, invalidated or rejected')
  expect(asideOf(...decided('x'), event('map:reopened', { id: 'x', reason: 'rejected', why: 4 }))[0]).toContain('text')
  expect(asideOf(...decided('x'), event('map:removed', { id: 'x', reparent: false }), reopen('x'))[0]).toContain('is removed')
})

test('a link made again with a new reason keeps its place in the log', () => {
  const first = fold(...decided('a'), ...decided('b'), link('b', 'a', 'depends_on', 'one'))
  const state = fold(...decided('a'), ...decided('b'), link('b', 'a', 'depends_on', 'one'), link('b', 'a', 'depends_on', 'two'))
  expect(state.linkLines).toEqual(first.linkLines)
  expect(state.links.find((l) => l.from === 'b')?.why).toBe('two')
})
