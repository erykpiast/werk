import { describe, expect, test } from 'bun:test'
import type { PipelineEvent } from './pipeline.ts'
import { isVisualSession, visualCost } from './visual-cost.ts'

let seq = 0
const ev = (type: 'step.started' | 'step.ended', payload: Record<string, unknown>): PipelineEvent =>
  ({ seq: ++seq, at: '2026-11-07T10:00:00.000Z', actor: 'agent', type, payload }) as unknown as PipelineEvent

const session = (ticket: string, pass: number, name: string, costUsd: number, ms: number) =>
  ev('step.ended', { build: `b-${ticket}`, ticket, step: 'session', pass, name, costUsd, ms, result: 'ok' })
const passEnd = (ticket: string, pass: number, ms: number, rec: Record<string, unknown> = {}) => [
  ev('step.started', { build: `b-${ticket}`, ticket, step: 'pass', pass }),
  ev('step.ended', { build: `b-${ticket}`, ticket, step: 'pass', pass, ms, result: 'green', pass_end: { green: true, ...rec } }),
]

describe('the visual judge cost (#ms-visual-cost)', () => {
  test("a judge session is named by its pass, apart from the review's and the builder's", () => {
    expect(isVisualSession('visual-3')).toBe(true)
    expect(isVisualSession('review-3')).toBe(false)
    expect(isVisualSession('pass-3')).toBe(false)
    expect(isVisualSession(undefined)).toBe(false)
  })

  test("gives each judged ticket the judge's share of its cost and time, and counts its blocking findings", () => {
    const events = [
      // T: two passes. The judge blocks once, then passes.
      session('T', 1, 'pass-1', 1.0, 600_000),
      session('T', 1, 'visual-1', 0.2, 120_000),
      ...passEnd('T', 1, 900_000, { visual: [{ severity: 'HIGH' }, { severity: 'LOW' }] }),
      session('T', 2, 'pass-2', 1.4, 900_000),
      session('T', 2, 'visual-2', 0.1, 120_000),
      ...passEnd('T', 2, 1_200_000, { visual: [] }),
      // U: no screen changed, so no judge step, and not in the denominator.
      session('U', 1, 'pass-1', 3.0, 600_000),
      ...passEnd('U', 1, 600_000),
    ]
    const c = visualCost(events)
    expect(c.tickets).toEqual([
      {
        ticket: 'T',
        at: expect.any(String),
        costUsd: 2.7,
        ms: 2_100_000,
        judgeUsd: expect.closeTo(0.3, 9),
        judgeMs: 240_000,
        costShare: expect.closeTo(0.3 / 2.7, 9),
        timeShare: expect.closeTo(240 / 2100, 9),
        blocking: 1,
      },
    ])
    expect(c.costShare).toMatchObject({ n: 1, max: expect.closeTo(0.3 / 2.7, 9) })
  })

  test('a judged ticket with no recorded cost or time has a share of zero, and no tickets give an empty shape', () => {
    const c = visualCost([session('T', 1, 'visual-1', 0, 0), ...passEnd('T', 1, 0, { visual: null })])
    expect(c.tickets[0]).toMatchObject({ costShare: 0, timeShare: 0, blocking: 0 })
    expect(visualCost([]).costShare).toEqual({ n: 0, median: 0, p90: 0, max: 0 })
  })
})
