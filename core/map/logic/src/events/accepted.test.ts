import { expect, test } from 'bun:test'
import { accept, add, asideOf, fold, link } from './testkit.ts'

test('an accept makes a ghost real, and its held link goes live with no second event', () => {
  const held = fold(add('a'), add('b'), link('a', 'b', 'depends_on', 'r'), accept('a'))
  expect(held.cards.get('a')?.ghost).toBe(false)
  expect(held.links).toHaveLength(1)
  expect(held.cards.get('b')?.ghost).toBe(true)
})

test('an accept of a real node or a node the map lacks is refused', () => {
  expect(asideOf(accept('what'))).toEqual(['3: #what is already real: only a ghost is accepted'])
  expect(asideOf(accept('nope'))).toEqual(['3: no node #nope in the map'])
})

test('a child becomes real after its parent, never before', () => {
  expect(asideOf(add('p'), add('c', { parent: 'p' }), accept('c'))).toEqual(['5: #c sits under the ghost #p: a parent becomes real before its child'])
  const both = fold(add('p'), add('c', { parent: 'p' }), accept('p'), accept('c'))
  expect(both.setAside).toEqual([])
  expect([both.cards.get('p')?.ghost, both.cards.get('c')?.ghost]).toEqual([false, false])
})
