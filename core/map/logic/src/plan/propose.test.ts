import { expect, test } from 'bun:test'
import { accept, decided, fold } from '../events/testkit.ts'
import { planAccept, planDiscard } from './carry.ts'
import { planPropose } from './propose.ts'

test('a proposal is one event with the words it changes, the ops read from JSON and the reasons split at the first equals sign', () => {
  const plan = planPropose({
    id: '#q',
    why: 'New.',
    ops: '[{"tag":"new","new":"a"}]',
    dependsWhy: ['#d=Takes a = b'],
  })
  expect(plan.events).toEqual([
    {
      type: 'map:proposed',
      id: 'q',
      title: undefined,
      why: 'New.',
      ops: [{ tag: 'new', new: 'a' }],
      who: undefined,
      noBasis: undefined,
      unchallenged: undefined,
      reasons: [{ to: 'd', why: 'Takes a = b' }],
    },
  ])
  expect(plan.lines[0]).toContain('waits for the person')
})

test('a call that cannot be read is refused before any event', () => {
  expect(() => planPropose({ id: '' })).toThrow('a proposal needs an id')
  expect(() => planPropose({ id: 'q', ops: 'nope' })).toThrow('the ops are not JSON')
  expect(() => planPropose({ id: 'q', dependsWhy: ['no equals sign'] })).toThrow('<target>="<the new reason>"')
})

test('an accept of a pending change names an amend on a decided card, and a discard drops the change', () => {
  const state = fold(...decided('q'), { type: 'map:proposed', at: 'x', actor: 'a', id: 'q', why: 'New.' })
  expect(planAccept(state, { id: 'q' })).toMatchObject({ events: [{ type: 'map:accepted', id: 'q' }] })
  expect(planAccept(state, { id: 'q' }).lines[0]).toContain('an amend')
  expect(planDiscard(state, { id: 'q' }).events).toEqual([{ type: 'map:proposal-discarded', id: 'q' }])
  expect(accept('q').type).toBe('map:accepted')
})
