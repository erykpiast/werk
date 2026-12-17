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

test('a discard leaves the thread, and a new proposal of the id labels the old notes as about earlier words', () => {
  const note = (text: string) => event('map:noted', { id: 'a', text })
  const map = fold(add('a'), note('old'), discard('a'), add('a'), note('new'))
  expect(map.notes.map(({ text, earlier, line }) => [text, earlier, line])).toEqual([
    ['old', true, 4],
    ['new', false, 7],
  ])
  expect(asideOf(note('x'))).toEqual(['3: no node #a in the map: a note goes on a node that is there'])
})
