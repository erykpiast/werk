import { expect, test } from 'bun:test'
import { canArchive, moveAllowed } from './moves.ts'

test('the table allows each named move for its makers only', () => {
  expect(moveAllowed('blocked', 'ready', 'agent')).toBe(true)
  expect(moveAllowed('ready', 'building', 'trigger')).toBe(true)
  expect(moveAllowed('ready', 'building', 'agent')).toBe(false)
  expect(moveAllowed('ready', 'merging', 'merge-loop')).toBe(false)
  expect(moveAllowed('done', 'ready', 'merge-loop')).toBe(false)
})

test('only a ready, blocked or building ticket can be archived', () => {
  expect(['blocked', 'ready', 'building', 'merging', 'done'].map((c) => canArchive(c as never))).toEqual([true, true, true, false, false])
})
