import { expect, test } from 'bun:test'
import { add, asideOf, fold } from './testkit.ts'

test('an added card folds as a ghost under its parent, with every word it was given', () => {
  const map = fold(add('x', { why: 'Because.', body: 'Rule.', who: 'you', status: 'proto', noBasis: 'root only', unchallenged: 'none weighed' }))
  expect(map.cards.get('x')).toMatchObject({
    kind: 'card',
    title: 'X',
    why: 'Because.',
    body: 'Rule.',
    status: 'proto',
    who: 'you',
    parent: 'what',
    ghost: true,
    noBasis: 'root only',
    unchallenged: 'none weighed',
  })
  expect(map.order).toEqual(['what', 'how', 'x'])
})

test('an option and a source fold as ghosts with no parent and their own words', () => {
  const map = fold(
    add('o', { kind: 'option', parent: null, whyNot: 'Too slow.' }),
    add('s', { kind: 'source', parent: null, url: 'https://x.test', finding: 'It is slow.' }),
  )
  expect(map.cards.get('o')).toMatchObject({ kind: 'option', whyNot: 'Too slow.', parent: null, ghost: true })
  expect(map.cards.get('s')).toMatchObject({ kind: 'source', url: 'https://x.test', finding: 'It is slow.', parent: null })
})

test('a second add of the same id is refused, as a ghost and as a real node', () => {
  expect(asideOf(add('x'), add('x'))).toEqual(["4: #x is already proposed: a ghost's words are frozen, so discard it and propose it again"])
  expect(asideOf(add('what'))).toEqual(['3: #what is already in the map: an id is added once'])
})

test('an add refuses the decided status, an unknown status, kind or who, and a missing title', () => {
  expect(asideOf(add('x', { status: 'decided' }))[0]).toContain('never added decided')
  expect(asideOf(add('x', { status: 'done' }))[0]).toContain('open or proto')
  expect(asideOf(add('x', { kind: 'excerpt' }))[0]).toContain('a card, an option or a source')
  expect(asideOf(add('x', { who: 'them' }))[0]).toContain('you, me or prototype')
  expect(asideOf(add('x', { title: ' ' }))[0]).toBe('3: a node needs a title')
  expect(asideOf(add('bad id'))[0]).toContain('is not one')
})

test('an option or a source takes no parent', () => {
  expect(asideOf(add('o', { kind: 'option', parent: 'what' }))).toEqual(['3: an option takes no parent: it belongs to a card through a link'])
  expect(asideOf(add('s', { kind: 'source', parent: 'what' }))[0]).toContain('a source takes no parent')
})

test('a card needs a parent that is a card in the map, and a ghost parent is allowed', () => {
  expect(asideOf(add('x', { parent: null }))).toEqual(['3: a card sits under a parent'])
  expect(asideOf(add('x', { parent: 'nope' }))).toEqual(['3: no card #nope to put the card under'])
  expect(asideOf(add('o', { kind: 'option', parent: null }), add('x', { parent: 'o' }))[0]).toContain('#o is an option, not a card')
  expect(asideOf(add('s', { kind: 'source', parent: null }), add('x', { parent: 's' }))[0]).toContain('#s is a source, not a card')
  expect(asideOf(add('g'), add('x', { parent: 'g' }))).toEqual([])
})
