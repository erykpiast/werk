import { expect, test } from 'bun:test'
import type { BoardEvent } from './events.ts'
import { boardView, foldBoard } from './fold.ts'
import { blockingRun, hasUnfinished, planIdFor } from './plan.ts'

const at = '2026-01-01T00:00:00Z'
const ev = (type: string, fields: Record<string, unknown>, actor = 'agent'): BoardEvent => ({ type, at, actor, ...fields })
const started = (plan = 'plan-w', fields: Record<string, unknown> = {}) =>
  ev('board:plan-started', { plan, subtree: 'w', pid: 10, commit: 'abc', ...fields })
const step = (plan = 'plan-w', value = 'placing') => ev('board:plan-step', { plan, step: value })
const ended = (plan = 'plan-w', result = 'ok', reason = 'the run ended') => ev('board:plan-ended', { plan, result, reason })
const planned = (id: string, fields: Record<string, unknown> = {}) => ev('board:planned', { id, title: 't', blockedBy: [], ...fields })

test('a plan id is made from the subtree id', () => {
  expect(planIdFor('checkout')).toBe('plan-checkout')
})

test('a plan holds its start, the step it reached and its end', () => {
  const state = foldBoard([
    started('plan-w', { changes: 'h1' }),
    step('plan-w', 'ticket writer'),
    step(),
    ended('plan-w', 'failed', 'a check failed'),
  ])
  expect(state.setAside).toEqual([])
  expect(state.plans.get('plan-w')).toMatchObject({
    id: 'plan-w',
    subtree: 'w',
    pid: null,
    stamp: { commit: 'abc', changes: 'h1' },
    step: 'placing',
    steps: [
      { step: 'ticket writer', at },
      { step: 'placing', at },
    ],
    result: 'failed',
    reason: 'a check failed',
  })
})

test('a step or an end for a plan with no start is refused', () => {
  const state = foldBoard([step(), ended()])
  expect(state.plans.size).toBe(0)
  expect(state.setAside.map((line) => line.why)).toEqual([
    'no plan plan-w has a start: a step or an end follows a start',
    'no plan plan-w has a start: a step or an end follows a start',
  ])
})

test('a step or an end for a plan that ended already is refused', () => {
  const state = foldBoard([started(), ended(), step(), ended('plan-w', 'stopped', 'again')])
  expect(state.setAside.map((line) => line.why)).toEqual(['plan plan-w ended already', 'plan plan-w ended already'])
  expect(state.plans.get('plan-w')?.result).toBe('ok')
})

test('a malformed plan event is set aside with its reason', () => {
  const state = foldBoard([
    ev('board:plan-started', { subtree: 'w', pid: 1, commit: 'a' }),
    ev('board:plan-started', { plan: 'p', pid: 1, commit: 'a' }),
    ev('board:plan-started', { plan: 'p', subtree: 'w', pid: 0, commit: 'a' }),
    ev('board:plan-started', { plan: 'p', subtree: 'w', pid: 1 }),
    ev('board:plan-started', { plan: 'p', subtree: 'w', pid: 1, commit: 'a', changes: '' }),
    started(),
    step('plan-w', 'dreaming'),
    ev('board:plan-step', {}),
    ended('plan-w', 'meh'),
    ended('plan-w', 'ok', ' '),
  ])
  expect(state.setAside.map((line) => line.why)).toEqual([
    'a plan needs an id',
    'a plan needs the subtree it plans',
    'a plan names the process that holds it',
    'a plan names the commit of the pipeline code that runs it',
    'the hash of the changes is text',
    'a plan step is spec writer, ticket writer, placing',
    'the event names no plan',
    'a plan ends ok, failed, stopped',
    'the end of a plan gives its reason',
  ])
})

test('a second plan of the subtree takes the card of the first', () => {
  const state = foldBoard([started(), ended(), started('plan-w', { pid: 20 })])
  expect(state.plans.get('plan-w')).toMatchObject({ pid: 20 })
  expect(state.plans.get('plan-w')?.endedAt).toBeUndefined()
  expect(state.plans.size).toBe(1)
})

test('a ticket that a plan placed keeps the plan id, and a run records the plan of its start', () => {
  const state = foldBoard([
    planned('w/01', { plan: 'plan-w' }),
    planned('w/02'),
    planned('w/02', { plan: 'plan-w' }),
    ev('board:run-started', { run: 'w.r1', subtree: 'w', pid: 10, commit: 'abc', plan: 'plan-w' }),
  ])
  expect(state.tickets.get('w/01')?.plan).toBe('plan-w')
  expect(state.tickets.get('w/02')?.plan).toBe('plan-w')
  expect(state.runs.get('w.r1')?.plan).toBe('plan-w')
  expect(foldBoard([ev('board:run-started', { run: 'r', subtree: 'w', pid: 1, commit: 'a', plan: '' })]).setAside).toHaveLength(1)
})

test('the board view names the runs and plans whose process lives', () => {
  const state = foldBoard([
    started('plan-a', { subtree: 'a', pid: 11 }),
    started('plan-b', { subtree: 'b', pid: 12 }),
    ev('board:run-started', { run: 'a.r1', subtree: 'a', pid: 13, commit: 'c' }),
    ev('board:run-started', { run: 'b.r1', subtree: 'b', pid: 14, commit: 'c' }),
    ended('plan-b'),
  ])
  const view = boardView(state, (pid) => pid === 11 || pid === 13 || pid === 12)
  expect(view.plans.map((plan) => plan.id)).toEqual(['plan-a', 'plan-b'])
  expect(view.livePlans).toEqual(['plan-a'])
  expect(view.liveRuns).toEqual(['a.r1'])
})

test('a run or a plan in progress on the subtree or an ancestor blocks a start, and one on a descendant does not', () => {
  const state = foldBoard([
    ev('board:run-started', { run: 'top.r1', subtree: 'top', pid: 5, commit: 'c', plan: 'plan-top' }),
    started('plan-mid', { subtree: 'mid', pid: 6 }),
    ev('board:run-started', { run: 'leaf.r1', subtree: 'leaf', pid: 7, commit: 'c' }),
  ])
  const alive = () => true
  expect(blockingRun(state, ['leaf'], alive)).toMatchObject({ kind: 'run', id: 'leaf.r1', subtree: 'leaf' })
  expect(blockingRun(state, ['mid', 'top'], alive)).toMatchObject({ kind: 'run', id: 'top.r1', plan: 'plan-top' })
  expect(blockingRun(state, ['mid', 'top'], (pid) => pid !== 5)).toMatchObject({ kind: 'plan', id: 'plan-mid' })
  expect(blockingRun(state, ['mid'], alive)).toMatchObject({ kind: 'plan', id: 'plan-mid', plan: 'plan-mid' })
  expect(blockingRun(state, ['top'], (pid) => pid !== 5)).toBeUndefined()
  expect(blockingRun(state, ['other'], alive)).toBeUndefined()
})

test('a run whose process is gone, or that ended, blocks nothing; a run with no plan points at its subtree plan card', () => {
  const state = foldBoard([
    ev('board:run-started', { run: 'a.r1', subtree: 'a', pid: 5, commit: 'c' }),
    ev('board:run-started', { run: 'b.r1', subtree: 'b', pid: 6, commit: 'c' }),
    ev('board:run-stopped', { run: 'b.r1', reason: 'x' }),
  ])
  expect(blockingRun(state, ['a'], () => true)?.plan).toBe('plan-a')
  expect(blockingRun(state, ['a'], () => false)).toBeUndefined()
  expect(blockingRun(state, ['b'], () => true)).toBeUndefined()
})

test('a subtree has unfinished work while a ticket of it is ready, blocked, building or merging', () => {
  const state = foldBoard([planned('w/01'), planned('x/01')])
  expect(hasUnfinished(state, 'w')).toBe(true)
  expect(hasUnfinished(state, 'v')).toBe(false)
  const moved = (id: string, to: string, maker: string) => ev('board:moved', { id, to, maker, reason: '' })
  const done = foldBoard([
    planned('w/01'),
    moved('w/01', 'building', 'trigger'),
    moved('w/01', 'merging', 'builder-loop'),
    moved('w/01', 'done', 'merge-loop'),
    planned('w/02'),
    ev('board:archived', { id: 'w/02', reason: 'no' }),
  ])
  expect(hasUnfinished(done, 'w')).toBe(false)
})
