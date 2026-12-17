import { expect, test } from 'bun:test'
import { accept, add, event, fold } from '../events/testkit.ts'
import { planAccept, planDiscard } from './carry.ts'
import { listRemoved, planRemove, planRestore } from './remove.ts'

const state = () => fold(add('p'), add('c', { parent: 'p' }), accept('p'), accept('c'))

test('a removal by the person applies at once, and names what goes and the restore', () => {
  const plan = planRemove(state(), { id: '#p' }, true)
  expect(plan.events).toEqual([{ type: 'map:removed', id: 'p', reparent: false }])
  expect(plan.lines).toEqual(['removed #p, #c', 'A restore brings them back: werk restore p'])
})

test('a removal by an agent is a proposal, and the reparent flag goes on the event', () => {
  const plan = planRemove(state(), { id: 'p', reparent: true }, false)
  expect(plan.events).toEqual([{ type: 'map:removal-proposed', id: 'p', reparent: true }])
  expect(plan.lines[0]).toContain('until the person accepts it')
  expect(() => planRemove(state(), { id: '' }, true)).toThrow('a removal needs an id')
})

test('an accept of a pending removal removes the card, and a discard of it drops the pending change', () => {
  const pending = fold(add('p'), accept('p'), event('map:removal-proposed', { id: 'p', reparent: true }))
  expect(planAccept(pending, { id: 'p' }).events).toEqual([{ type: 'map:removed', id: 'p', reparent: true }])
  expect(planDiscard(pending, { id: 'p' }).events).toEqual([{ type: 'map:removal-discarded', id: 'p' }])
})

test('a restore names what comes back, and the list of removals names each removal with its title', () => {
  const out = fold(add('p'), add('c', { parent: 'p' }), accept('p'), accept('c'), event('map:removed', { id: 'p', reparent: false }))
  expect(planRestore(out, { id: 'p' }).lines).toEqual(['restored #p, #c'])
  expect(planRestore(out, { id: '#zz' }).events).toEqual([{ type: 'map:restored', id: 'zz' }])
  expect(listRemoved(out)).toEqual([{ id: 'p', title: 'P', nodes: ['p', 'c'], reparented: [] }])
})
