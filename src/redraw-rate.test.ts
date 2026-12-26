import { describe, expect, test } from 'bun:test'
import type { DiagramRunEnded, PipelineEvent } from './pipeline.ts'
import { type DiagramRun, diagramRuns, redrawGauge, redrawRate, windowDays } from './redraw-rate.ts'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-20T00:00:00.000Z')
const ago = (d: number) => new Date(NOW - d * DAY).toISOString()

function ev(seq: number, payload: unknown, type: 'step.ended' | 'step.started' = 'step.ended', at = ago(1)): PipelineEvent {
  return { seq, at, actor: 'agent', type, payload } as PipelineEvent
}

const end = (p: Partial<DiagramRunEnded>): DiagramRunEnded => ({
  stage: 'diagram',
  step: 'diagram',
  result: 'updated',
  cards: ['a'],
  ms: 10,
  ...p,
})

const run = (p: Partial<DiagramRun>): DiagramRun => ({ at: ago(1), result: 'updated', cards: ['a'], ms: 10, ...p })

describe('diagramRuns', () => {
  test('reads each diagram run with its time, and drops the stage and step names', () => {
    const runs = diagramRuns([ev(1, end({ kind: 'local', reason: 'renamed', costUsd: 0.5, detail: 'x' }), 'step.ended', ago(2))])
    expect(runs).toEqual([
      { at: ago(2), result: 'updated', kind: 'local', reason: 'renamed', cards: ['a'], ms: 10, costUsd: 0.5, detail: 'x' },
    ])
  })

  test('other steps, starts and unknown results are not runs', () => {
    const runs = diagramRuns([
      ev(1, { stage: 'plan', step: 'turn' }),
      ev(2, { build: 'b', ticket: 't', step: 'session', ms: 1, result: 'ok' }),
      ev(3, end({}), 'step.started'),
      ev(4, { stage: 'diagram', step: 'other', result: 'updated', cards: [] }),
      ev(5, end({ result: 'weird' as 'updated' })),
      ev(6, end({ result: 'failed' })),
    ])
    expect(runs.map((r) => r.result)).toEqual(['failed'])
  })

  test('a run with no card list reads as one with no cards', () => {
    const p = { ...end({}), cards: undefined }
    expect(diagramRuns([ev(1, p)])[0]?.cards).toEqual([])
  })
})

describe('redrawRate', () => {
  test('the share counts only updated runs that one card started', () => {
    const r = redrawRate([
      run({ kind: 'local' }),
      run({ kind: 'local' }),
      run({ kind: 'local' }),
      run({ kind: 'restructure', reason: 'group split', cards: ['b'] }),
      run({ kind: 'restructure', reason: 'boundary', cards: ['a', 'b'] }),
      run({ kind: 'local', cards: ['a', 'c'] }),
      run({ result: 'unchanged' }),
      run({ result: 'failed', cards: ['a'] }),
    ])
    expect(r).toMatchObject({ local: 3, restructure: 1, batched: 2, unchanged: 1, failed: 1, undeclared: 0, n: 4, share: 0.75 })
  })

  test('an updated run that names no card is batched, not one-card', () => {
    expect(redrawRate([run({ kind: 'local', cards: [] })])).toMatchObject({ batched: 1, n: 0, share: null })
  })

  test('a one-card update that declared no kind is counted apart, outside the share', () => {
    expect(redrawRate([run({}), run({ kind: 'local' })])).toMatchObject({ undeclared: 1, local: 1, n: 1, share: 1 })
  })

  test('with no one-card update the share is null', () => {
    expect(redrawRate([run({ result: 'unchanged' })]).share).toBeNull()
    expect(redrawRate([]).share).toBeNull()
  })

  test('each restructure in the window is listed, batched or not, newest first, with its cards', () => {
    const r = redrawRate([
      run({ at: ago(5), kind: 'restructure', reason: 'old', cards: ['a'] }),
      run({ at: ago(2), kind: 'restructure', cards: ['b', 'c'] }),
      run({ at: ago(1), kind: 'local' }),
    ])
    expect(r.restructures).toEqual([
      { at: ago(2), reason: '', cards: ['b', 'c'] },
      { at: ago(5), reason: 'old', cards: ['a'] },
    ])
  })

  test('only runs at or after the window start count', () => {
    const r = redrawRate(
      [
        run({ at: ago(10), kind: 'restructure', reason: 'out' }),
        run({ at: ago(3), kind: 'local' }),
        run({ at: 'not a date', kind: 'local' }),
      ],
      NOW - 7 * DAY,
    )
    expect(r).toMatchObject({ local: 1, restructure: 0, n: 1, restructures: [] })
  })
})

describe('windowDays', () => {
  test('reads whole days, and nothing else', () => {
    expect(windowDays('30d')).toBe(30)
    expect(windowDays(' 7 d ')).toBe(7)
    expect(windowDays('last 10 runs')).toBeNull()
    expect(windowDays(undefined)).toBeNull()
  })
})

describe('redrawGauge', () => {
  const runs = [run({ at: ago(20), kind: 'restructure' }), run({ at: ago(3), kind: 'local' })]

  test('the window is the criterion window', () => {
    expect(redrawGauge(runs, { window: '7d' }, NOW, 30)).toMatchObject({ criterion: true, days: 7, n: 1, share: 1 })
  })

  test('with no criterion, the fallback window applies and the gauge says so', () => {
    expect(redrawGauge(runs, undefined, NOW, 30)).toMatchObject({ criterion: false, days: 30, n: 2, share: 0.5 })
  })

  test('a criterion with an unreadable window falls back; a null fallback is all time', () => {
    expect(redrawGauge([...runs, run({ at: ago(400), kind: 'local' })], { window: 'last 5' }, NOW, null)).toMatchObject({
      criterion: true,
      days: null,
      n: 3,
    })
  })
})
