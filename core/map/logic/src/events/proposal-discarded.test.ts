import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold } from './testkit.ts'

const propose = event('map:proposed', { id: 'a', why: 'New.' })
const discard = event('map:proposal-discarded', { id: 'a' })

test('a discard drops a pending change of words, and the card keeps its words', () => {
  const map = fold(add('a', { why: 'Old.' }), accept('a'), propose, discard)
  expect(map.cards.get('a')).toMatchObject({ pending: null, why: 'Old.' })
})

test('a card with no pending change of words, or a removed card, has nothing to discard', () => {
  expect(asideOf(add('a'), accept('a'), discard)[0]).toContain('no pending change of words')
  const out = [add('a'), accept('a'), event('map:removed', { id: 'a', reparent: false })]
  expect(asideOf(...out, discard)[0]).toContain('is removed')
})
