import { expect, test } from 'bun:test'
import { accept, add, fold } from '../events/testkit.ts'
import { planLink, planUnlink } from './links.ts'

test('a link takes ids with or without a hash sign, and keeps the reason as written', () => {
  const plan = planLink(fold(add('a'), add('b')), { from: '#a', to: 'b', type: 'depends_on', why: '#a takes b' })
  expect(plan.events).toEqual([{ type: 'map:linked', from: 'a', to: 'b', link: 'depends_on', why: '#a takes b' }])
})

test('a link of a ghost prints that it is held', () => {
  const state = fold(add('a'), add('b'), accept('a'))
  expect(planLink(state, { from: 'a', to: 'b', type: 'supported_by' }).lines).toEqual([
    'linked #a --supported_by--> #b (held: it goes live once both ends are real)',
  ])
  expect(planLink(fold(), { from: 'what', to: 'how', type: 'depends_on', why: 'r' }).lines).toEqual(['linked #what --depends_on--> #how'])
})

test('an unlink names the link it takes out', () => {
  const plan = planUnlink({ from: '#a', to: '#b', type: 'depends_on' })
  expect(plan.events).toEqual([{ type: 'map:unlinked', from: 'a', to: 'b', link: 'depends_on' }])
  expect(plan.lines).toEqual(['unlinked #a --depends_on--> #b'])
})
