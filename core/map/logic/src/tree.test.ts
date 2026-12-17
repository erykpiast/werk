import { expect, test } from 'bun:test'
import { accept, add, fold, link } from './events/testkit.ts'
import { ancestors, childrenOf, dependencyClosure, dropLineageLinks, findLink, inLineage, isAncestor, isHeld, linksOf, removeNode } from './tree.ts'

const map = fold(add('a'), add('b', { parent: 'a' }), add('c', { parent: 'b' }), add('d'), link('d', 'a', 'depends_on', 'r'), accept('a'))

test('the ancestors of a card run from the nearest up to the top card', () => {
  expect(ancestors(map, 'c')).toEqual(['b', 'a', 'what'])
  expect(ancestors(map, 'what')).toEqual([])
  expect(ancestors(map, 'nope')).toEqual([])
})

test('a loop in a hand-written parent chain ends the walk', () => {
  const looped = fold(add('x'), add('y', { parent: 'x' }))
  const x = looped.cards.get('x')
  if (x) x.parent = 'y'
  expect(ancestors(looped, 'y')).toEqual(['x', 'y'])
})

test('lineage joins a card to its ancestors and descendants, and no one else', () => {
  expect(isAncestor(map, 'a', 'c')).toBe(true)
  expect(isAncestor(map, 'c', 'a')).toBe(false)
  expect(inLineage(map, 'c', 'a')).toBe(true)
  expect(inLineage(map, 'c', 'd')).toBe(false)
})

test('children, links and a found link read from the map', () => {
  expect(childrenOf(map, 'a').map((card) => card.id)).toEqual(['b'])
  expect(linksOf(map, 'a')).toHaveLength(1)
  expect(linksOf(map, 'c')).toEqual([])
  expect(findLink(map, 'd', 'a', 'depends_on')?.why).toBe('r')
  expect(findLink(map, 'd', 'a', 'supported_by')).toBeUndefined()
})

test('a link is held while either end is a ghost, and live when both are real', () => {
  const held = fold(add('a'), add('b'), accept('a'), link('a', 'b', 'depends_on', 'r'))
  expect(isHeld(held, held.links[0] as never)).toBe(true)
  const live = fold(add('a'), add('b'), accept('a'), accept('b'), link('a', 'b', 'depends_on', 'r'))
  expect(isHeld(live, live.links[0] as never)).toBe(false)
})

test('dropping lineage links keeps a link that crosses branches and removes one that does not', () => {
  const state = fold(add('a'), add('b', { parent: 'a' }), add('c'))
  state.links.push(
    { from: 'b', to: 'a', type: 'depends_on', why: 'r' },
    { from: 'b', to: 'c', type: 'depends_on', why: 'r' },
    { from: 'b', to: 'a', type: 'supported_by', why: '' },
  )
  dropLineageLinks(state)
  expect(state.links.map((l) => `${l.to}:${l.type}`)).toEqual(['c:depends_on', 'a:supported_by'])
})

test('removing a node removes its links and its place in the order', () => {
  const state = fold(add('a'), add('b'), link('a', 'b', 'depends_on', 'r'))
  removeNode(state, 'b')
  expect(state.cards.has('b')).toBe(false)
  expect(state.order).not.toContain('b')
  expect(state.links).toEqual([])
})

test('the dependency closure follows depends_on at any distance and skips cards that are not decided', () => {
  const state = fold(
    add('a'),
    add('b'),
    add('c'),
    add('d'),
    link('a', 'b', 'depends_on', 'r'),
    link('b', 'c', 'depends_on', 'r'),
    link('c', 'd', 'depends_on', 'r'),
    link('c', 'a', 'depends_on', 'r'),
    accept('a'),
    accept('b'),
    accept('c'),
    accept('d'),
  )
  for (const id of ['a', 'b', 'c']) state.cards.get(id)!.status = 'decided'
  expect(dependencyClosure(state, ['a'])).toEqual(['a', 'b', 'c'])
  expect(dependencyClosure(state, ['c', 'zzz'])).toEqual(['c', 'a', 'b'])
  expect(dependencyClosure(state, [])).toEqual([])
})
