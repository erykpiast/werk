import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold, link } from './testkit.ts'

const option = (id: string) => add(id, { kind: 'option', parent: null, whyNot: 'Lost.' })
const source = (id: string) => add(id, { kind: 'source', parent: null, finding: 'Found.' })

test('a depends_on link keeps its reason, and linking the pair again replaces the reason', () => {
  const map = fold(add('a'), add('b'), link('a', 'b', 'depends_on', 'a takes the grid of b'), link('a', 'b', 'depends_on', 'a takes the sizes of b'))
  expect(map.links).toEqual([{ from: 'a', to: 'b', type: 'depends_on', why: 'a takes the sizes of b' }])
})

test('a depends_on link needs a reason, and never points at the card itself, an ancestor or a descendant', () => {
  expect(asideOf(add('a'), add('b'), link('a', 'b', 'depends_on'))[0]).toContain('needs a why')
  expect(asideOf(add('a'), link('a', 'a', 'depends_on', 'self'))[0]).toContain('cannot depend on itself')
  expect(asideOf(add('a'), add('a1', { parent: 'a' }), link('a1', 'a', 'depends_on', 'up'))[0]).toContain('#a is an ancestor of #a1')
  expect(asideOf(add('a'), add('a1', { parent: 'a' }), link('a', 'a1', 'depends_on', 'down'))[0]).toContain('#a1 is a descendant of #a')
  expect(asideOf(add('a'), add('a1', { parent: 'a' }), add('b'), link('a1', 'b', 'depends_on', 'across'))).toEqual([])
})

test('the lineage rule holds for ghosts and for real cards alike', () => {
  expect(asideOf(add('a'), add('a1', { parent: 'a' }), accept('a'), accept('a1'), link('a1', 'what', 'depends_on', 'up'))).toHaveLength(1)
})

test('a link needs two nodes that the map has, and a link type it knows', () => {
  expect(asideOf(link('x', 'what', 'depends_on', 'r'))).toEqual(['3: no node #x in the map'])
  expect(asideOf(add('a'), link('a', 'y', 'depends_on', 'r'))).toEqual(['4: no node #y in the map'])
  expect(asideOf(add('a'), add('b'), link('a', 'b', 'relates_to'))[0]).toContain('refines, depends_on, supported_by or alternative_to')
})

test('an option has exactly one link, alternative_to, to one card', () => {
  expect(asideOf(option('o'), add('c'), link('o', 'c', 'depends_on', 'r'))[0]).toContain('exactly one link, alternative_to')
  expect(asideOf(option('o'), add('c'), link('o', 'c', 'alternative_to'))).toEqual([])
  expect(asideOf(option('o'), add('c'), add('d'), link('o', 'c', 'alternative_to'), link('o', 'd', 'alternative_to'))[0]).toContain(
    'an option belongs to one card',
  )
  expect(asideOf(add('c'), add('d'), link('c', 'd', 'alternative_to'))[0]).toContain('from an option to a card')
  expect(asideOf(add('c'), option('o'), link('c', 'o', 'depends_on', 'r'))[0]).toContain('from a card to a card')
})

test('a card cites a source with supported_by, and nothing else does', () => {
  expect(asideOf(add('c'), source('s'), link('c', 's', 'supported_by'))).toEqual([])
  expect(asideOf(add('c'), add('d'), link('c', 'd', 'supported_by'))[0]).toContain('from a card to a source')
})

const loose = (id: string) => event('map:root-added', { id, title: id.toUpperCase() })

test('a refines link gives a card with no parent its one parent, and drops a depends_on link that is now lineage', () => {
  const map = fold(loose('x'), add('p'), accept('p'), link('x', 'p', 'depends_on', 'r'), link('x', 'p', 'refines'))
  expect(map.cards.get('x')?.parent).toBe('p')
  expect(map.links).toEqual([])
  expect(map.setAside).toEqual([])
})

test('a refines link refuses a second parent, a loop, a real card under a ghost and a top card', () => {
  expect(asideOf(add('x'), add('p'), link('x', 'p', 'refines'))).toEqual([
    '5: #x already sits under #what: a card has one parent, so move it instead',
  ])
  expect(asideOf(add('x'), link('x', 'what', 'refines'))).toEqual(['4: #x already sits under #what'])
  expect(asideOf(add('p'), add('c', { parent: 'p' }), link('p', 'c', 'refines'))[0]).toContain('would close a loop')
  expect(asideOf(add('p'), link('p', 'p', 'refines'))[0]).toContain('would close a loop')
  expect(asideOf(link('what', 'how', 'refines'))).toEqual(['3: #what is a top card and has no parent'])
  expect(asideOf(loose('x'), add('g'), link('x', 'g', 'refines'))[0]).toContain('a real card never sits under a ghost')
  expect(asideOf(loose('x'), add('g'), accept('g'), link('x', 'g', 'refines'))).toEqual([])
})
