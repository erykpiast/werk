import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold } from './testkit.ts'

const propose = event('map:removal-proposed', { id: 'a', reparent: false })
const drop = event('map:removal-discarded', { id: 'a' })

test('a discard of a pending removal leaves the card in the map with no pending change', () => {
  const map = fold(add('a'), accept('a'), propose, drop)
  expect(map.cards.get('a')?.pending).toBeNull()
})

test('a discard of a card with no pending change is refused', () => {
  expect(asideOf(add('a'), accept('a'), drop)).toEqual(['5: #a has no pending change to discard'])
})
