import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold } from './testkit.ts'

test('a restore brings the card back and leaves the removal record empty', () => {
  const map = fold(add('a'), accept('a'), event('map:removed', { id: 'a', reparent: false }), event('map:restored', { id: 'a' }))
  expect(map.cards.has('a')).toBe(true)
  expect(map.removals).toEqual([])
})

test('a restore of a live node is refused', () => {
  expect(asideOf(add('a'), accept('a'), event('map:restored', { id: 'a' }))[0]).toContain('only a removed node is restored')
})

test('a restore of a node that went out with another card, of a node the map lacks, and of a card whose parent is out is refused', () => {
  const tree = [add('p'), add('c', { parent: 'p' }), accept('p'), accept('c')]
  const removed = (id: string) => event('map:removed', { id, reparent: false })
  expect(asideOf(...tree, removed('p'), event('map:restored', { id: 'c' }))[0]).toContain('went out with #p: restore #p')
  expect(asideOf(event('map:restored', { id: 'nope' }))[0]).toContain('no removed node #nope')
  expect(asideOf(...tree, removed('c'), removed('p'), event('map:restored', { id: 'c' }))[0]).toContain('restore #p first')
})
