import { expect, test } from 'bun:test'
import { asideOf, decided, event, fold, reopen } from './testkit.ts'

const rederive = (id: string, confirm: unknown) => event('map:rederived', { id, confirm })
const back = event('map:status-set', { id: 'a', status: 'decided' })
const base = [...decided('a'), ...decided('b', ['a']), reopen('a'), back]

test('a confirm that lists the link it read records a review of the card', () => {
  const state = fold(...base, rederive('b', ['a']))
  expect(state.setAside).toEqual([])
  expect(state.reviews.get('b')).toBe(state.line)
})

test('a confirm of a card with no stale mark is refused', () => {
  expect(asideOf(...decided('a'), rederive('a', []))[0]).toContain('carries no stale mark')
})

test('a confirm that leaves out a link is refused, and so is a confirm of a node that is not a card or is removed', () => {
  expect(asideOf(...base, rederive('b', []))[0]).toContain('werk rederive b --confirm a')
  expect(asideOf(rederive('nope', []))[0]).toContain('no card #nope')
  expect(asideOf(...base, rederive('b', 'a'))[0]).toContain('lists card ids')
  expect(asideOf(...base, event('map:removed', { id: 'b', reparent: false }), rederive('b', ['a']))[0]).toContain('is removed')
})
