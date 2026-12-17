import { expect, test } from 'bun:test'
import { fold } from './testkit.ts'

test('a root card folds decided and real, with no parent', () => {
  expect(fold().cards.get('how')).toMatchObject({ status: 'decided', ghost: false, parent: null, title: 'How shop is built' })
})
