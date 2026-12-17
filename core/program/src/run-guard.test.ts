import { expect, test } from 'bun:test'
import { emptyMap } from '@werk/map'
import { blockingMessage, subtreeChain } from './run-guard.ts'

test('the chain of a subtree is the subtree and then the cards above it, nearest first', () => {
  const map = emptyMap()
  const card = (id: string, parent: string | null) => map.cards.set(id, { id, parent } as never)
  card('top', null)
  card('mid', 'top')
  card('leaf', 'mid')
  expect(subtreeChain(map, 'leaf')).toEqual(['leaf', 'mid', 'top'])
  expect(subtreeChain(map, 'top')).toEqual(['top'])
})

test('a refusal names the blocking run with its process, and a plan with the card that shows it', () => {
  expect(blockingMessage({ kind: 'run', id: 'w.r1', subtree: 'w', pid: 42, plan: 'plan-w' })).toBe(
    'run w.r1 is in progress on #w (process 42): see its tickets with `werk ticket list`, or stop it first',
  )
  expect(blockingMessage({ kind: 'plan', id: 'plan-w', subtree: 'w', pid: 7, plan: 'plan-w' })).toContain(
    'plan plan-w is in progress on #w (process 7)',
  )
})
