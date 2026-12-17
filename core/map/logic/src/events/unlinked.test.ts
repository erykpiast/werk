import { expect, test } from 'bun:test'
import { add, asideOf, event, fold, link } from './testkit.ts'

const unlink = (from: string, to: string, type: string) => event('map:unlinked', { from, to, link: type })

test('an unlink takes one link out of the map and leaves the others', () => {
  const map = fold(add('a'), add('b'), add('c'), link('a', 'b', 'depends_on', 'r'), link('a', 'c', 'depends_on', 'r'), unlink('a', 'b', 'depends_on'))
  expect(map.links.map((l) => l.to)).toEqual(['c'])
  expect(map.setAside).toEqual([])
})

test('an unlink of a link the map lacks, or of a type it does not know, is refused', () => {
  expect(asideOf(add('a'), add('b'), unlink('a', 'b', 'depends_on'))).toEqual(['5: no depends_on link from #a to #b'])
  expect(asideOf(unlink('a', 'b', 'likes'))[0]).toContain('refines, depends_on, supported_by or alternative_to')
})

test('a refines link is the place of a card, so it is never unlinked', () => {
  expect(asideOf(add('a'), unlink('a', 'what', 'refines'))[0]).toContain('keeps its parent')
})
