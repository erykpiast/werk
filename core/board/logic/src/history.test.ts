import { expect, test } from 'bun:test'
import type { BoardEvent } from './events.ts'
import { foldBoard } from './fold.ts'
import { recordHistory } from './history.ts'
import { emptyBoard } from './fold.ts'

const ev = (type: string, at: string, fields: Record<string, unknown>): BoardEvent => ({ type, at, actor: 'agent', ...fields })
const line = { item: 'criterion-1', score: 4, gap: '', decision: false, regression: false, passed: true }

test('a ticket has been in its column since its latest move, and a replan keeps that time', () => {
  const state = foldBoard([
    ev('board:planned', '2026-01-01T00:00:00Z', { id: 'w/01', title: 'one', blockedBy: [] }),
    ev('board:moved', '2026-01-02T00:00:00Z', { id: 'w/01', to: 'building', maker: 'trigger', reason: '' }),
    ev('board:planned', '2026-01-03T00:00:00Z', { id: 'w/02', title: 'two', blockedBy: [] }),
  ])
  expect(state.history.get('w/01')?.since).toBe('2026-01-02T00:00:00Z')
  expect(state.history.get('w/02')?.since).toBe('2026-01-03T00:00:00Z')
  const again = foldBoard([
    ev('board:planned', '2026-01-01T00:00:00Z', { id: 'w/01', title: 'one', blockedBy: [] }),
    ev('board:planned', '2026-01-05T00:00:00Z', { id: 'w/01', title: 'one, again', blockedBy: [] }),
  ])
  expect(again.history.get('w/01')?.since).toBe('2026-01-01T00:00:00Z')
})

test('a grade is kept under the build and the pass it came from', () => {
  const state = foldBoard([
    ev('board:planned', '2026-01-01T00:00:00Z', { id: 'w/01', title: 'one', blockedBy: [] }),
    ev('board:moved', '2026-01-01T00:00:01Z', { id: 'w/01', to: 'building', maker: 'trigger', reason: '' }),
    ev('board:build-started', '2026-01-01T00:00:02Z', { id: 'w/01', run: 'r', cap: 5 }),
    ev('board:graded', '2026-01-01T00:00:03Z', { id: 'w/01', pass: 2, lines: [line], missing: ['scope'] }),
  ])
  expect(state.history.get('w/01')?.builds).toHaveLength(1)
  expect(state.history.get('w/01')?.builds[0]?.grades.get(2)).toEqual({ lines: [line], missing: ['scope'] })
})

test('an event with no ticket id, or a grade before any build, changes nothing', () => {
  const state = emptyBoard()
  recordHistory(state, ev('board:run-ended', '2026-01-01T00:00:00Z', { run: 'r' }))
  recordHistory(state, ev('board:graded', '2026-01-01T00:00:00Z', { id: 'w/01', pass: 1, lines: [], missing: [] }))
  expect(state.history.get('w/01')?.builds).toEqual([])
})
