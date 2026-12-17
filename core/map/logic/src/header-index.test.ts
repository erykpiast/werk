import { expect, test } from 'bun:test'
import { accept, add, fold, link } from './events/testkit.ts'
import { headerIndex } from './header-index.ts'

test('the index lists each real node in map order with its words and its parent, and no body', () => {
  const state = fold(add('a', { why: 'Because a.', body: 'A long body.' }), accept('a'), add('b', { parent: 'a' }), accept('b'))
  const nodes = headerIndex(state)
  expect(nodes.map((node) => node.id)).toEqual(['what', 'how', 'a', 'b'])
  expect(nodes[2]).toEqual({
    id: 'a',
    kind: 'card',
    title: 'A',
    reason: 'Because a.',
    status: 'open',
    stale: false,
    postponed: false,
    parent: 'what',
    rollup: { cards: 2, open: 2, proto: 0, decided: 0, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 },
  })
  expect(nodes[3]?.parent).toBe('a')
  expect(nodes[0]?.parent).toBeNull()
  expect(JSON.stringify(nodes)).not.toContain('A long body.')
})

test('a ghost is left out of the index', () => {
  const state = fold(add('a'), accept('a'), add('ghost'))
  expect(headerIndex(state).map((node) => node.id)).not.toContain('ghost')
})

test('an option reads its reason as why it lost, and a source as its finding', () => {
  const state = fold(
    add('a'),
    accept('a'),
    add('o', { kind: 'option', parent: null, whyNot: 'It lost.' }),
    accept('o'),
    add('s', { kind: 'source', parent: null, finding: 'It found.' }),
    accept('s'),
    link('o', 'a', 'alternative_to'),
  )
  const byId = new Map(headerIndex(state).map((node) => [node.id, node]))
  expect(byId.get('o')?.reason).toBe('It lost.')
  expect(byId.get('s')?.reason).toBe('It found.')
  expect(byId.get('o')?.parent).toBeNull()
})
