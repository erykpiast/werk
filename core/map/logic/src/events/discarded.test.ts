import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold, link } from './testkit.ts'

const discard = (id: string) => event('map:discarded', { id })

test('a discard drops a ghost and every link that touches it', () => {
  const map = fold(add('a'), add('b'), add('c'), link('a', 'b', 'depends_on', 'r'), link('c', 'a', 'depends_on', 'r'), discard('a'))
  expect(map.cards.has('a')).toBe(false)
  expect(map.order).toEqual(['what', 'how', 'b', 'c'])
  expect(map.links).toEqual([])
})

test('a discard of a real node or a node the map lacks is refused', () => {
  expect(asideOf(discard('what'))[0]).toContain('only a ghost is discarded')
  expect(asideOf(discard('nope'))).toEqual(['3: no node #nope in the map'])
  expect(asideOf(add('a'), accept('a'), discard('a'))[0]).toContain('is real')
})

test('a child leaves before its parent', () => {
  expect(asideOf(add('p'), add('c', { parent: 'p' }), discard('p'))).toEqual(['5: #p still has the child #c: a child leaves before its parent'])
  expect(asideOf(add('p'), add('c', { parent: 'p' }), discard('c'), discard('p'))).toEqual([])
})
