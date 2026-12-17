import { expect, test } from 'bun:test'
import { accept, add, event, fold, link } from './events/testkit.ts'
import { applyRemoval, applyRestore, outRefusal, removalHolding, takenBy } from './removal.ts'

const option = (id: string) => add(id, { kind: 'option', parent: null, whyNot: 'Lost.' })
const source = (id: string) => add(id, { kind: 'source', parent: null, finding: 'Found.' })
const real = (...ids: string[]) => ids.map((id) => accept(id))

// session has the child session-ttl and an option, and cites two sources: one only it cites, one that login cites too.
const shop = () =>
  fold(
    add('login'),
    add('session'),
    add('session-ttl', { parent: 'session' }),
    option('session:opt0'),
    source('own'),
    source('shared'),
    ...real('login', 'session', 'session-ttl', 'session:opt0', 'own', 'shared'),
    link('session:opt0', 'session', 'alternative_to'),
    link('session', 'own', 'supported_by'),
    link('session', 'shared', 'supported_by'),
    link('login', 'shared', 'supported_by'),
    link('login', 'session', 'depends_on', 'login takes the session'),
  )

test('a removal takes the subtree, the options and the sources that no remaining card cites', () => {
  const state = shop()
  expect(takenBy(state, 'session', false).nodes).toEqual(['session', 'session-ttl', 'session:opt0', 'own'])
  expect(takenBy(state, 'session', true)).toEqual({ nodes: ['session', 'session:opt0', 'own'], reparented: ['session-ttl'] })
  expect(takenBy(state, 'session:opt0', false).nodes).toEqual(['session:opt0'])
  expect(takenBy(state, 'nope', false)).toEqual({ nodes: ['nope'], reparented: [] })
})

test('a removal moves the nodes and their links out of the live map, and a restore brings the same ones back with the same links', () => {
  const state = shop()
  const links = [...state.links]
  const order = [...state.order]
  applyRemoval(state, 'session', false)
  expect([...state.cards.keys()]).toEqual(['what', 'how', 'login', 'shared'])
  expect(state.links).toEqual([{ from: 'login', to: 'shared', type: 'supported_by', why: '' }])
  expect(state.outLinks).toHaveLength(4)
  expect(removalHolding(state, 'session-ttl')?.id).toBe('session')
  applyRestore(state, 'session')
  expect(state.order).toEqual(order)
  expect(state.removed.size).toBe(0)
  expect(state.removals).toEqual([])
  expect(state.links).toHaveLength(links.length)
  expect(state.links.find((l) => l.type === 'depends_on')).toBe(links.find((l) => l.type === 'depends_on'))
})

test('a reparent removal moves the children up and the restore moves them back, unless the child moved on', () => {
  const state = shop()
  applyRemoval(state, 'session', true)
  expect(state.cards.get('session-ttl')?.parent).toBe('what')
  applyRestore(state, 'session')
  expect(state.cards.get('session-ttl')?.parent).toBe('session')

  const moved = shop()
  applyRemoval(moved, 'session', true)
  const ttl = moved.cards.get('session-ttl')
  if (ttl) ttl.parent = 'login'
  applyRestore(moved, 'session')
  expect(moved.cards.get('session-ttl')?.parent).toBe('login')
})

test('a link waits while one end is out, even when the other end comes back first', () => {
  const state = shop()
  applyRemoval(state, 'login', false)
  applyRemoval(state, 'session', false)
  applyRestore(state, 'login')
  expect(state.links.some((l) => l.type === 'depends_on')).toBe(false)
  applyRestore(state, 'session')
  expect(state.links.some((l) => l.type === 'depends_on')).toBe(true)
  expect(state.outLinks).toEqual([])
})

test('a restore or a removal that the map does not know changes nothing', () => {
  const state = shop()
  applyRestore(state, 'session')
  applyRemoval(state, 'nope', false)
  expect(state.removals).toEqual([])
})

test('a refusal names the removal that holds the node, and says nothing for a live node', () => {
  const state = shop()
  expect(outRefusal(state, 'session', 7, undefined)).toBeUndefined()
  applyRemoval(state, 'session', false)
  expect(outRefusal(state, 'session')).toBe('#session is removed: restore it first with werk restore session')
  expect(outRefusal(state, 'login', 'session-ttl')).toBe('#session-ttl is removed with #session: restore it first with werk restore session')
})

test('a removal is one event and its restore is another', () => {
  const state = fold(add('a'), accept('a'), event('map:removed', { id: 'a', reparent: false }), event('map:restored', { id: 'a' }))
  expect(state.setAside).toEqual([])
  expect(state.cards.has('a')).toBe(true)
})
