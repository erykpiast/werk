import { expect, test } from 'bun:test'
import { add, asideOf, event, fold, link } from './testkit.ts'

const kill = (fields: Record<string, unknown>) => event('map:kill-added', { id: 'x', ...fields })

test('the state of a criterion is recorded by its number, and a number out of range is refused', () => {
  const set = (n: number, state: string) => event('map:kill-state-set', { id: 'x', n, state, detail: 'saw it' })
  const card = fold(add('x'), kill({ form: 'revisit' }), kill({ form: 'revisit' }), set(2, 'fired')).cards.get('x')
  expect(card?.kills.map((k) => k.state)).toEqual([null, 'fired'])
  expect(card?.kills[1]?.detail).toBe('saw it')
  expect(asideOf(add('x'), set(1, 'fired'))[0]).toContain('has no kill criterion')
  expect(asideOf(add('x'), kill({ form: 'revisit' }), set(3, 'fired'))[0]).toContain('criteria 1 to 1')
  expect(asideOf(add('x'), kill({ form: 'revisit' }), set(1, 'dead'))[0]).toContain('monitored, unmonitored or fired')
  expect(asideOf(event('map:kill-state-set', { id: 'nope', n: 1, state: 'fired' }))[0]).toContain('no card #nope')
})
