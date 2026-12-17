import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold, link } from './testkit.ts'

const move = (id: string, parent: string) => event('map:moved', { id, parent })

test('a move changes the parent of a card', () => {
  const map = fold(add('a'), add('b'), move('b', 'a'))
  expect(map.cards.get('b')?.parent).toBe('a')
})

test('a move that turns a depends_on link into a lineage link removes the link', () => {
  const map = fold(add('a'), add('b'), add('c'), link('b', 'a', 'depends_on', 'r'), link('b', 'c', 'depends_on', 'r'), move('b', 'a'))
  expect(map.links.map((l) => l.to)).toEqual(['c'])
})

test('a move refuses a loop, a real card under a ghost, a top card and a node the map lacks', () => {
  expect(asideOf(add('a'), add('b', { parent: 'a' }), move('a', 'b'))[0]).toContain('would close a loop')
  expect(asideOf(add('a'), move('a', 'a'))[0]).toContain('would close a loop')
  expect(asideOf(add('a'), add('b'), accept('a'), move('a', 'b'))[0]).toContain('a real card never sits under a ghost')
  expect(asideOf(move('what', 'how'))).toEqual(['3: #what is a top card and does not move'])
  expect(asideOf(move('nope', 'what'))).toEqual(['3: no card #nope in the map'])
  expect(asideOf(add('a'), move('a', 'nope'))).toEqual(['4: no card #nope to move #a under'])
})

test('a ghost moves under a ghost, and a real card moves under a real card', () => {
  expect(asideOf(add('a'), add('b'), move('b', 'a'))).toEqual([])
  expect(asideOf(add('a'), add('b'), accept('a'), accept('b'), move('b', 'a'))).toEqual([])
})
