import { expect, test } from 'bun:test'
import { accept, add, asideOf, decided, event, fold, link } from './testkit.ts'

test('an accept makes a ghost real, and its held link goes live with no second event', () => {
  const held = fold(add('a'), add('b'), link('a', 'b', 'depends_on', 'r'), accept('a'))
  expect(held.cards.get('a')?.ghost).toBe(false)
  expect(held.links).toHaveLength(1)
  expect(held.cards.get('b')?.ghost).toBe(true)
})

test('an accept of a real node or a node the map lacks is refused', () => {
  expect(asideOf(accept('what'))).toEqual(['3: #what is already real: only a ghost or a pending change is accepted'])
  expect(asideOf(accept('nope'))).toEqual(['3: no node #nope in the map'])
})

test('a child becomes real after its parent, never before', () => {
  expect(asideOf(add('p'), add('c', { parent: 'p' }), accept('c'))).toEqual(['5: #c sits under the ghost #p: a parent becomes real before its child'])
  const both = fold(add('p'), add('c', { parent: 'p' }), accept('p'), accept('c'))
  expect(both.setAside).toEqual([])
  expect([both.cards.get('p')?.ghost, both.cards.get('c')?.ghost]).toEqual([false, false])
})

test('an accept commits a pending change on an open card and marks nothing, and it needs a pending change on a real card', () => {
  const pending = [
    add('a', { why: 'Old.' }),
    accept('a'),
    event('map:proposed', { id: 'a', title: 'T', why: 'New.', who: 'me', unchallenged: 'None.' }),
  ]
  const map = fold(...pending, accept('a'))
  expect(map.cards.get('a')).toMatchObject({ title: 'T', why: 'New.', who: 'me', unchallenged: 'None.', pending: null })
  expect(map.changes).toEqual([])
  expect(asideOf(add('a'), accept('a'), accept('a'))[0]).toContain('only a ghost or a pending change')
})

test('an accept of a pending removal is not an amend', () => {
  expect(asideOf(add('a'), accept('a'), event('map:removal-proposed', { id: 'a', reparent: false }), accept('a'))[0]).toContain(
    'only a ghost or a pending change',
  )
})

test('an accept on a decided card is an amend: it records the change, clears its own marks, and runs the decide check on the new version', () => {
  const card = [...decided('a', [], { why: 'Old.' })]
  const amended = fold(...card, event('map:proposed', { id: 'a', why: 'New.' }), accept('a'))
  expect(amended.changes).toMatchObject([{ id: 'a', kind: 'amended', why: 'New.' }])
  expect(amended.reviews.has('a')).toBe(true)
  const needsOption = asideOf(...card, event('map:proposed', { id: 'a', who: 'you' }), accept('a'))
  expect(needsOption[0]).toContain('is an amend and the new version does not hold')
  expect(needsOption[0]).toContain('option')
})

test('an amend whose link reason names a link that is gone is refused', () => {
  const lines = asideOf(
    ...decided('b'),
    ...decided('a', ['b']),
    event('map:proposed', { id: 'a', reasons: [{ to: 'b', why: 'New.' }] }),
    event('map:unlinked', { from: 'a', to: 'b', link: 'depends_on' }),
    accept('a'),
  )
  expect(lines[0]).toContain('has no depends_on link')
})
