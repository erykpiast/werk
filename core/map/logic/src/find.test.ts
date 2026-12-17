import { expect, test } from 'bun:test'
import { accept, add, decided, event, fold, link, reopen } from './events/testkit.ts'
import { findWork } from './find.ts'

const ids = (state: ReturnType<typeof fold>, scope?: string) => findWork(state, scope).map((card) => card.id)

test('find lists open and proto cards breadth first, the card itself first, and no decided card', () => {
  const state = fold(
    ...decided('top'),
    ...decided('z', [], { parent: 'top' }),
    add('x', { parent: 'top' }),
    accept('x'),
    add('y', { parent: 'top', status: 'proto' }),
    accept('y'),
    add('deep', { parent: 'x' }),
    accept('deep'),
  )
  expect(ids(state, 'top')).toEqual(['x', 'y', 'deep'])
  expect(ids(state, 'x')).toEqual(['x', 'deep'])
})

test('find leaves out a paused card, a postponed card and a stale card, and lists a card reopened as rejected', () => {
  const state = fold(
    ...decided('top'),
    ...decided('p', [], { parent: 'top' }),
    ...decided('paused', ['p'], { parent: 'top' }),
    ...decided('base', [], { parent: 'top' }),
    ...decided('stale', ['base'], { parent: 'top' }),
    ...decided('search', [], { parent: 'top' }),
    reopen('p', 'postponed', 'later'),
    reopen('base', 'invalidated', 'wrong'),
    reopen('search', 'rejected', 'no'),
    // base is open again, so the card that depends on it is marked stale, not listed.
  )
  const listed = ids(state, 'top')
  expect(listed).toContain('search')
  expect(listed).toContain('base')
  expect(listed).not.toContain('p')
  expect(listed).not.toContain('paused')
  expect(listed).not.toContain('stale')
})

test('find with no scope reads each tree, and never lists a ghost, an option or a source', () => {
  const state = fold(
    add('open'),
    accept('open'),
    add('ghost'),
    add('o', { kind: 'option', parent: null, whyNot: 'no' }),
    accept('o'),
    add('s', { kind: 'source', parent: null }),
    accept('s'),
    link('o', 'open', 'alternative_to'),
    event('map:noted', { id: 'open', text: 'hi' }),
  )
  expect(ids(state)).toEqual(['open'])
  expect(ids(state, 'ghost')).toEqual([])
  expect(ids(state, 'o')).toEqual([])
  expect(ids(state, 'missing')).toEqual([])
})
