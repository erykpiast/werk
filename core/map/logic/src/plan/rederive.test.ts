import { expect, test } from 'bun:test'
import { decided, event, fold, reopen } from '../events/testkit.ts'
import { Refusal } from '../refusal.ts'
import { planRederive } from './rederive.ts'

const back = event('map:status-set', { id: 'a', status: 'decided' })
const state = fold(...decided('a'), ...decided('b', ['a']), reopen('a'), back)

test('a confirm with every older link is one event', () => {
  expect(planRederive(state, { id: 'b', confirm: ['#a'] }).events).toEqual([{ type: 'map:rederived', id: 'b', confirm: ['a'] }])
})

test('a card with no stale mark writes nothing', () => {
  const plan = planRederive(state, { id: 'a' })
  expect(plan.events).toEqual([])
  expect(plan.lines[0]).toContain('no stale mark')
})

test('a confirm that leaves out a link is refused with the full command', () => {
  expect(() => planRederive(state, { id: 'b' })).toThrow('werk rederive b --confirm a')
})

test('the decided status runs the decide check once the marks are clear', () => {
  expect(planRederive(state, { id: 'b', confirm: ['a'], status: 'decided' }).events).toHaveLength(1)
  const card = state.cards.get('b')
  if (!card) throw new Error('b is missing')
  const stripped = { ...state, cards: new Map(state.cards).set('b', { ...card, kills: [] }) }
  expect(() => planRederive(stripped, { id: 'b', confirm: ['a'], status: 'decided' })).toThrow('kill')
})

test('a rederive refuses a missing card and a status other than decided', () => {
  expect(() => planRederive(state, { id: 'nope' })).toThrow(Refusal)
  expect(() => planRederive(state, { id: 'b', status: 'open' })).toThrow('decided')
  expect(() => planRederive(state, { id: '' })).toThrow(Refusal)
})
