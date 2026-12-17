import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold, link } from './testkit.ts'

const remove = (id: string, reparent = false) => event('map:removed', { id, reparent })
const restore = (id: string) => event('map:restored', { id })

const tree = () => [add('p'), add('c', { parent: 'p' }), accept('p'), accept('c')]

test('a removal takes the card and its subtree out of the live map, and keeps them apart', () => {
  const map = fold(...tree(), remove('p'))
  expect([...map.cards.keys()]).toEqual(['what', 'how'])
  expect([...map.removed.keys()]).toEqual(['p', 'c'])
  expect(map.setAside).toEqual([])
})

test('a removal is refused for a top card, a ghost, a source, a node the map lacks and a node already out', () => {
  expect(asideOf(remove('what'))[0]).toContain('top card')
  expect(asideOf(add('g'), remove('g'))[0]).toContain('discarded, not removed')
  expect(asideOf(add('s', { kind: 'source', parent: null }), accept('s'), remove('s'))[0]).toContain('is a source')
  expect(asideOf(remove('nope'))).toEqual(['3: no node #nope in the map'])
  expect(asideOf(...tree(), remove('p'), remove('c'))[0]).toContain('restore it first with werk restore p')
})

test('a reparent removal moves the direct children to the grandparent', () => {
  const map = fold(...tree(), remove('p', true))
  expect(map.cards.get('c')?.parent).toBe('what')
  expect(map.removals[0]).toMatchObject({ id: 'p', reparented: ['c'], parent: 'what' })
})

test('a removal makes a link wait, and a write that names a removed node is refused with the restore', () => {
  const state = [...tree(), add('o'), accept('o'), link('o', 'p', 'depends_on', 'o takes p'), remove('p')]
  const map = fold(...state)
  expect(map.outLinks).toHaveLength(1)
  expect(map.links).toEqual([])
  expect(asideOf(...state, link('o', 'p', 'depends_on', 'again'))[0]).toContain('werk restore p')
  expect(asideOf(...state, link('o', 'c', 'depends_on', 'again'))[0]).toContain('#c is removed with #p')
  expect(asideOf(...state, add('p'))[0]).toContain('werk restore p')
  expect(asideOf(...state, add('x', { parent: 'p' }))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:edited', { id: 'p', body: 'b' }))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:retitled', { id: 'p', title: 'T' }))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:moved', { id: 'p', parent: 'how' }))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:moved', { id: 'o', parent: 'p' }))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:unlinked', { from: 'o', to: 'p', link: 'depends_on' }))[0]).toContain('werk restore p')
  expect(asideOf(...state, accept('p'))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:discarded', { id: 'p' }))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:removal-proposed', { id: 'p', reparent: false }))[0]).toContain('werk restore p')
  expect(asideOf(...state, event('map:removal-discarded', { id: 'p' }))[0]).toContain('werk restore p')
})

test('a removal takes the options of every card it takes, and a source stays while another card cites it', () => {
  const map = fold(
    add('c'),
    add('d'),
    add('o', { kind: 'option', parent: null }),
    add('s', { kind: 'source', parent: null }),
    add('t', { kind: 'source', parent: null }),
    ...['c', 'd', 'o', 's', 't'].map(accept),
    link('o', 'c', 'alternative_to'),
    link('c', 's', 'supported_by'),
    link('c', 't', 'supported_by'),
    link('d', 't', 'supported_by'),
    remove('c'),
  )
  expect([...map.removed.keys()].sort()).toEqual(['c', 'o', 's'])
})

test('a restore brings back exactly one removal and refuses a node that went out with another card or whose parent is out', () => {
  expect(fold(...tree(), remove('p'), restore('p')).cards.has('c')).toBe(true)
  expect(asideOf(...tree(), remove('p'), restore('c'))[0]).toContain('went out with #p')
  expect(asideOf(...tree(), remove('c'), remove('p'), restore('c'))[0]).toContain('is still removed: restore #p first')
  expect(asideOf(...tree(), remove('c'), remove('p'), restore('p'), restore('c'))).toEqual([])
  expect(asideOf(restore('what'))[0]).toContain('only a removed node is restored')
  expect(asideOf(restore('nope'))[0]).toContain('no removed node #nope')
})

test('restores of separate removals commute', () => {
  const log = [...tree(), add('q'), accept('q'), remove('c'), remove('q')]
  const a = fold(...log, restore('c'), restore('q'))
  const b = fold(...log, restore('q'), restore('c'))
  expect(a.order).toEqual(b.order)
  expect([...a.cards.keys()]).toEqual(['what', 'how', 'p', 'c', 'q'].sort((x, y) => (a.rank.get(x) ?? 0) - (a.rank.get(y) ?? 0)))
  expect(a.cards.get('c')).toEqual(b.cards.get('c'))
})

test('a restore that comes before the removal of the parent keeps the child in place', () => {
  const map = fold(...tree(), remove('p', true), restore('p'))
  expect(map.cards.get('c')?.parent).toBe('p')
})

const withOption = (who = 'you', unchallenged = '') => [
  add('q'),
  add('o1', { kind: 'option', parent: null, whyNot: 'no' }),
  link('o1', 'q', 'alternative_to'),
  event('map:edited', { id: 'q', who }),
  ...(unchallenged ? [event('map:edited', { id: 'q', unchallenged })] : []),
  event('map:kill-added', { id: 'q', form: 'revisit' }),
  event('map:status-set', { id: 'q', status: 'decided' }),
  accept('o1'),
  accept('q'),
]

test('a free change that takes away the last option of a decided card is refused, and an option goes while another remains', () => {
  const lastRemoval = asideOf(...withOption(), remove('o1'))[0]
  expect(lastRemoval).toContain('is its last option')
  expect(asideOf(...withOption(), event('map:unlinked', { from: 'o1', to: 'q', link: 'alternative_to' }))[0]).toContain('is its last option')
  const two = [...withOption(), add('o2', { kind: 'option', parent: null }), link('o2', 'q', 'alternative_to'), accept('o2')]
  expect(asideOf(...two, remove('o1'))).toEqual([])
  expect(asideOf(...withOption('you', 'None.'), remove('o1'))).toEqual([])
  expect(asideOf(...withOption('me'), remove('o1'))).toEqual([])
})
