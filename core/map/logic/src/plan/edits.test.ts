import { expect, test } from 'bun:test'
import { planEdit, planMove, planRetitle } from './edits.ts'

test('a move takes ids with or without a hash sign', () => {
  expect(planMove({ id: '#a', parent: 'b' }).events).toEqual([{ type: 'map:moved', id: 'a', parent: 'b' }])
  expect(() => planMove({ id: 'a', parent: '' })).toThrow('a move needs an id')
})

test('a retitle keeps its new title as written', () => {
  const plan = planRetitle({ id: '#a', title: '#New' })
  expect(plan.events).toEqual([{ type: 'map:retitled', id: 'a', title: '#New' }])
  expect(plan.lines).toEqual(['retitled #a'])
})

test('an edit is one event with only the fields the call gave', () => {
  const event = planEdit({ id: '#a', body: 'Body.', who: 'me' }).events[0]
  expect(event).toMatchObject({ type: 'map:edited', id: 'a', body: 'Body.', who: 'me' })
  expect(event?.why).toBeUndefined()
  expect(planEdit({ id: 'a', noBasis: 'why' }).lines).toEqual(['edited #a'])
})
