import { expect, test } from 'bun:test'
import { event, fold } from './testkit.ts'

test('a root card folds decided and real, with no parent', () => {
  expect(fold().cards.get('how')).toMatchObject({ status: 'decided', ghost: false, parent: null, title: 'How shop is built' })
})

test('a top card made by hand may carry its reason', () => {
  const state = fold(event('map:root-added', { id: 'extra', title: 'Extra', why: 'Because.' }))
  expect(state.cards.get('extra')?.why).toBe('Because.')
  expect(fold().cards.get('what')?.why).toBe('')
})
