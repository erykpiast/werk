import { expect, test } from 'bun:test'
import { accept, add, decided, fold, reopen } from './events/testkit.ts'
import { scopeBlockers } from './scope.ts'

test('a subtree of decided cards has no blocker', () => {
  const state = fold(...decided('top'), ...decided('a', [], { parent: 'top' }), ...decided('b', [], { parent: 'a' }))
  expect(scopeBlockers(state, 'top')).toEqual([])
})

test('an open or proto card in the subtree blocks, and the walk goes no further below it', () => {
  const state = fold(
    ...decided('top'),
    add('x', { parent: 'top' }),
    accept('x'),
    add('y', { parent: 'top', status: 'proto' }),
    accept('y'),
    add('under', { parent: 'x' }),
    accept('under'),
  )
  expect(scopeBlockers(state, 'top')).toEqual(['x', 'y'])
})

test('the subtree card itself blocks when it is open', () => {
  expect(scopeBlockers(fold(add('top'), accept('top')), 'top')).toEqual(['top'])
})

test('a postponed card is out of the scope, with the cards below it', () => {
  const state = fold(
    ...decided('top'),
    ...decided('later', [], { parent: 'top' }),
    add('below', { parent: 'later' }),
    accept('below'),
    reopen('later', 'postponed', 'not now'),
  )
  expect(scopeBlockers(state, 'top')).toEqual([])
})

test('an open card that a subtree card depends on, or names by its id, blocks; its own subtree is second tier and never does', () => {
  const state = fold(
    ...decided('top'),
    ...decided('base'),
    ...decided('a', ['base'], { parent: 'top' }),
    reopen('base', 'rejected', 'wrong'),
    ...decided('named', [], { parent: 'top', why: 'It uses #other and #missing.' }),
    add('other'),
    accept('other'),
    ...decided('linked'),
    ...decided('b', ['linked'], { parent: 'top' }),
    add('second', { parent: 'linked' }),
    accept('second'),
  )
  expect(scopeBlockers(state, 'top')).toEqual(['base', 'other'])
})

test('a subtree that the map does not hold has no blocker', () => {
  expect(scopeBlockers(fold(...decided('top')), 'nope')).toEqual([])
})
