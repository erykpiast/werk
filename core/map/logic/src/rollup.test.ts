import { expect, test } from 'bun:test'
import { accept, add, decided, event, fold, reopen } from './events/testkit.ts'
import { rollupLine, rollupOf, rollups } from './rollup.ts'

/** A decided card with who decides and the author's no-option statement kept as given. */
const settled = (id: string, who: 'you' | 'me', unchallenged: string, fields: Record<string, unknown> = {}) => [
  add(id, { who, unchallenged, ...fields }),
  event('map:kill-added', { id, form: 'revisit' }),
  event('map:status-set', { id, status: 'decided' }),
  accept(id),
]

const tree = () => [
  ...decided('a'),
  ...decided('b', [], { parent: 'a' }),
  ...decided('c', [], { parent: 'a' }),
  add('d', { parent: 'a' }),
  accept('d'),
]

test('a card with two decided children and one open child counts four cards', () => {
  const rollup = rollupOf(fold(...tree()), 'a')
  expect(rollup).toMatchObject({ cards: 4, open: 1, proto: 0, decided: 3, postponedCards: 0, postponed: 0, stale: 0 })
  expect(rollupLine(rollup as NonNullable<typeof rollup>)).toBe('4 cards, 1 open, 3 decided')
})

test('unchallenged counts only decided cards that the person decides with a stated no-option', () => {
  const state = fold(
    ...settled('p', 'you', 'none weighed'),
    ...settled('q', 'you', 'none weighed', { parent: 'p' }),
    ...settled('r', 'me', 'reversible'),
    add('s', { who: 'you', unchallenged: 'x' }),
    accept('s'),
  )
  expect(rollupOf(state, 'q')?.unchallenged).toBe(1)
  expect(rollupOf(state, 'p')?.unchallenged).toBe(2)
  expect(rollupOf(state, 'r')?.unchallenged).toBe(0)
  expect(rollupOf(state, 's')?.unchallenged).toBe(0)
  expect(rollups(state).get('what')?.unchallenged).toBe(2)
})

test('a ghost counts nowhere and has no rollup', () => {
  const state = fold(...decided('a'), add('g', { parent: 'a' }))
  expect(rollupOf(state, 'a')?.cards).toBe(1)
  expect(rollupOf(state, 'g')).toBeUndefined()
  expect(rollupOf(state, 'nothing')).toBeUndefined()
})

test('the postponed ring counts a postponed card and the card it pauses, and a stale card is left out of it', () => {
  const state = fold(
    ...decided('p'),
    ...decided('m', ['p']),
    ...decided('x'),
    ...decided('q', ['m', 'x']),
    reopen('p', 'postponed', 'later'),
    reopen('x', 'invalidated', 'wrong'),
  )
  const top = rollupOf(state, 'what')
  expect(top).toMatchObject({ postponedCards: 1, postponed: 2, stale: 1 })
  expect(rollupOf(state, 'q')).toMatchObject({ stale: 1, postponed: 0 })
  expect(rollupOf(state, 'p')).toMatchObject({ open: 0, postponedCards: 1, postponed: 1 })
})

test('a proto card has its own count, and the statuses add up to the total', () => {
  const state = fold(add('a'), accept('a'), add('b', { parent: 'a', status: 'proto' }), accept('b'), event('map:noted', { id: 'a', text: 'x' }))
  const rollup = rollupOf(state, 'a')
  expect(rollup).toMatchObject({ cards: 2, open: 1, proto: 1 })
})

test('a card with no children has no line, and an empty count is left out', () => {
  const state = fold(...decided('a'))
  expect(rollupLine(rollupOf(state, 'a') as NonNullable<ReturnType<typeof rollupOf>>)).toBeUndefined()
  expect(rollupLine({ cards: 2, open: 0, proto: 0, decided: 1, postponedCards: 0, postponed: 0, stale: 1, unchallenged: 0 })).toBe(
    '2 cards, 1 decided, 1 stale',
  )
})
