import { describe, expect, test } from 'bun:test'
import type { PipelineEvent } from './events.ts'
import { emptyPipeline, foldPipeline, pipelineView, refusal } from './fold.ts'

const ev = (type: string, fields: Record<string, unknown>, at = '2026-01-01T00:00:00Z'): PipelineEvent => ({ type, at, actor: 'builder', ...fields })
const started = (step: string, fields: Record<string, unknown> = {}, run = 'b1') => ev('pipeline:started', { run, step, kind: 'session', ...fields })
const cost = (usd: number) => ({ usd, tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 } })
const ended = (step: string, fields: Record<string, unknown> = {}, run = 'b1', at = '2026-01-01T00:01:00Z') =>
  ev('pipeline:ended', { run, step, wallMs: 60000, result: 'green', cost: cost(1.5), ...fields }, at)

test('a started and an ended event of one step fold into one step with its wall time, cost and result', () => {
  const state = foldPipeline([started('pass1'), ended('pass1')])
  expect(pipelineView(state).steps).toEqual([
    {
      run: 'b1',
      id: 'pass1',
      kind: 'session',
      startedAt: '2026-01-01T00:00:00Z',
      endedAt: '2026-01-01T00:01:00Z',
      wallMs: 60000,
      cost: cost(1.5),
      result: 'green',
    },
  ])
  expect(state.setAside).toEqual([])
})

test('steps keep the order they started in, and a step with no ended event stays open', () => {
  const state = foldPipeline([started('a'), started('b', { parent: 'a', label: 'check' }), ended('b'), started('a', {}, 'b2')])
  expect(pipelineView(state).steps.map((s) => `${s.run}/${s.id}`)).toEqual(['b1/a', 'b1/b', 'b2/a'])
  expect(state.steps.get('b1/a')?.endedAt).toBeUndefined()
  expect(state.steps.get('b1/b')).toMatchObject({ parent: 'a', label: 'check' })
})

test('an ended event with no started step is set aside with its position and a reason', () => {
  const state = foldPipeline([started('a'), ended('ghost'), ended('a')])
  expect(state.setAside).toEqual([{ line: 2, type: 'pipeline:ended', why: 'no started step ghost in run b1' }])
  expect(state.steps.get('b1/a')?.result).toBe('green')
})

test('a step that started or ended twice keeps its first lines, and the repeats are set aside', () => {
  const state = foldPipeline([started('a'), started('a'), ended('a'), ended('a', { result: 'red' })])
  expect(state.setAside.map((a) => a.line)).toEqual([2, 4])
  expect(state.steps.get('b1/a')?.result).toBe('green')
})

test('a cost correction replaces the cost, the latest one wins, and the original line is still in the log', () => {
  const log = [
    started('a'),
    ended('a'),
    ev('pipeline:cost-corrected', { run: 'b1', step: 'a', cost: cost(2) }),
    ev('pipeline:cost-corrected', { run: 'b1', step: 'a', cost: cost(3) }),
  ]
  expect(foldPipeline(log.slice(0, 2)).steps.get('b1/a')?.cost?.usd).toBe(1.5)
  expect(foldPipeline(log.slice(0, 3)).steps.get('b1/a')?.cost?.usd).toBe(2)
  expect(foldPipeline(log).steps.get('b1/a')?.cost?.usd).toBe(3)
  expect(log[1]?.cost).toEqual(cost(1.5))
})

test('a correction for an unknown or an open step, or with a bad cost, is set aside', () => {
  const state = foldPipeline([
    ev('pipeline:cost-corrected', { run: 'b1', step: 'a', cost: cost(1) }),
    started('a'),
    ev('pipeline:cost-corrected', { run: 'b1', step: 'a', cost: cost(1) }),
    ended('a'),
    ev('pipeline:cost-corrected', { run: 'b1', step: 'a', cost: { usd: -1 } }),
  ])
  expect(state.setAside.map((a) => a.line)).toEqual([1, 3, 5])
  expect(state.steps.get('b1/a')?.cost?.usd).toBe(1.5)
})

test('a red step needs its gate and cause, and keeps them', () => {
  const bad = foldPipeline([started('a'), ended('a', { result: 'red' })])
  expect(bad.setAside[0]?.why).toContain('gate and its cause')
  const good = foldPipeline([started('a'), ended('a', { result: 'red', gate: 'unit', cause: 'code' })])
  expect(good.steps.get('b1/a')).toMatchObject({ result: 'red', gate: 'unit', cause: 'code' })
})

test('a check keeps its exit code and its detail file, and needs no cost', () => {
  const state = foldPipeline([
    started('c', { kind: 'check' }),
    ended('c', { cost: undefined, exitCode: 1, result: 'red', gate: 'unit', cause: 'code', detail: 'checks/b1.c.txt' }),
  ])
  expect(state.steps.get('b1/c')).toMatchObject({ exitCode: 1, detail: 'checks/b1.c.txt' })
  expect(state.steps.get('b1/c')?.cost).toBeUndefined()
})

describe('a malformed event is set aside at its own position', () => {
  const cases: [string, PipelineEvent[]][] = [
    ['a started step with no kind', [started('a', { kind: '' })]],
    ['a run id with a slash', [started('a', {}, 'x/y')]],
    ['a step id with a slash', [started('a/b')]],
    ['a parent that is not an id', [started('a', { parent: '../x' })]],
    ['a label that is not text', [started('a', { label: 3 })]],
    ['a pass number of zero', [started('a', { pass: 0 })]],
    ['a fractional pass number', [started('a', { pass: 1.5 })]],
    ['a pass number that is text', [started('a', { pass: '2' })]],
    ['an ended event with a negative wall time', [started('a'), ended('a', { wallMs: -1 })]],
    ['an ended event with no result', [started('a'), ended('a', { result: ' ' })]],
    ['an ended event with a bad cost', [started('a'), ended('a', { cost: { usd: 1 } })]],
    ['an ended event with a fractional exit code', [started('a'), ended('a', { exitCode: 1.5 })]],
    ['an ended event with an empty detail', [started('a'), ended('a', { detail: '' })]],
    ['an ended event with no step', [ev('pipeline:ended', { run: 'b1', wallMs: 1, result: 'green' })]],
    ['an ended event with no run', [ev('pipeline:ended', { step: 'a', wallMs: 1, result: 'green' })]],
    ['a stamp with no commit', [ev('pipeline:stamped', { run: 'b1' })]],
    ['a stamp with no run', [ev('pipeline:stamped', { commit: 'abc' })]],
    ['a stamp with an empty hash', [ev('pipeline:stamped', { run: 'b1', commit: 'abc', changes: '' })]],
  ]
  for (const [name, events] of cases) {
    test(name, () => {
      const state = foldPipeline(events)
      expect(state.setAside.length).toBe(1)
      expect(state.setAside[0]?.line).toBe(events.length)
    })
  }
})

test('a stamp is kept by run, the latest wins, and the changes hash is optional', () => {
  const state = foldPipeline([
    ev('pipeline:stamped', { run: 'b1', commit: 'abc' }),
    ev('pipeline:stamped', { run: 'b2', commit: 'def', changes: 'a1b2' }),
    ev('pipeline:stamped', { run: 'b1', commit: 'abd', changes: 'ff00' }),
  ])
  expect(pipelineView(state).stamps).toEqual([
    { run: 'b1', commit: 'abd', changes: 'ff00' },
    { run: 'b2', commit: 'def', changes: 'a1b2' },
  ])
})

test('a line of an unknown type is counted and passed over, and is not set aside', () => {
  const state = foldPipeline([ev('pipeline:future', {}), ev('map:added', {}), started('a')])
  expect(state.passedOver).toBe(2)
  expect(state.setAside).toEqual([])
})

test('refusal gives the reason a write would be refused for, and none for a good event', () => {
  const state = foldPipeline([started('a')])
  expect(refusal(state, ended('a'))).toBeUndefined()
  expect(refusal(state, started('a'))).toContain('started already')
  expect(refusal(emptyPipeline(), ev('pipeline:other', {}))).toBe('no rule for pipeline:other')
})

test('a started step keeps the pass number its event carries, and the ended event adds none', () => {
  const state = foldPipeline([started('p2.check', { pass: 2 }), ended('p2.check'), started('call')])
  expect(state.steps.get('b1/p2.check')?.pass).toBe(2)
  expect(state.steps.get('b1/call')).not.toHaveProperty('pass')
})
