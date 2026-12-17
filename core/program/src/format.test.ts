import { expect, test } from 'bun:test'
import { formatCard, formatVerbList } from './format.ts'

const card = { id: 'what', kind: 'card' as const, title: 'What shop does', why: '', body: '', status: 'decided' as const, parent: null }

test('a card prints its id, title and status, and nothing for words it does not have', () => {
  expect(formatCard(card)).toBe('#what — What shop does\nstatus: decided\n')
})

test('a card with a parent, a why and a body prints each in turn', () => {
  expect(formatCard({ ...card, id: 'x', parent: 'what', why: 'Because.', body: 'The rule.' })).toBe(
    '#x — What shop does\nstatus: decided\nparent: #what\n\nBecause.\n\nThe rule.\n',
  )
})

test('the verb list aligns each usage with its summary', () => {
  expect(
    formatVerbList([
      { name: 'a', usage: 'a', summary: 'First' },
      { name: 'bb', usage: 'bb <x>', summary: 'Second' },
    ]),
  ).toBe('werk verbs:\n  a       First\n  bb <x>  Second\n')
  expect(formatVerbList([])).toBe('werk verbs:\n')
})
