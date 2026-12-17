import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold } from './testkit.ts'

const propose = (id: string, reparent = false) => event('map:removal-proposed', { id, reparent })

test('a proposed removal is a pending change on a card that stays in the map', () => {
  const map = fold(add('a'), accept('a'), propose('a', true))
  expect(map.cards.get('a')?.pending).toEqual({ kind: 'removal', reparent: true })
  expect(map.removals).toEqual([])
})

test('a card holds at most one pending change, and the proposal follows the rules of a removal', () => {
  expect(asideOf(add('a'), accept('a'), propose('a'), propose('a'))[0]).toContain('already has a pending change')
  expect(asideOf(propose('what'))[0]).toContain('top card')
  expect(asideOf(add('a'), propose('a'))[0]).toContain('discarded, not removed')
})

test('a discard of the pending removal drops it, and a card with none has nothing to discard', () => {
  const dropped = event('map:removal-discarded', { id: 'a' })
  expect(fold(add('a'), accept('a'), propose('a'), dropped).cards.get('a')?.pending).toBeNull()
  expect(asideOf(add('a'), accept('a'), dropped)[0]).toContain('no pending change')
})

test('an accepted removal clears the pending change, and the restore brings the card back with none', () => {
  const map = fold(add('a'), accept('a'), propose('a'), event('map:removed', { id: 'a', reparent: false }), event('map:restored', { id: 'a' }))
  expect(map.cards.get('a')?.pending).toBeNull()
})
