import { expect, test } from 'bun:test'
import type { BoardView, Column, Plan, Run, Ticket } from '@werk/wire'
import { canStop, gateLine, planAddress, planCard, planCards, planLog, planOfHash, planOfTicket } from './plan.ts'

const ticket = (id: string, column: Column, fields: Partial<Ticket> = {}): Ticket => ({
  id,
  title: id,
  blockedBy: [],
  touches: [],
  cites: {},
  column,
  reason: '',
  builds: 0,
  passes: 0,
  cost: 0,
  spent: 0,
  free: 0,
  cap: 5,
  fingerprints: [],
  repeat: 0,
  masked: [],
  rulings: [],
  waived: [],
  blocks: 0,
  advice: [],
  ...fields,
})
const plan = (fields: Partial<Plan> = {}): Plan => ({
  id: 'plan-w',
  subtree: 'w',
  pid: 10,
  stamp: { commit: 'abcdef0123' },
  startedAt: '2026-01-01T00:00:00Z',
  steps: [],
  ...fields,
})
const run = (fields: Partial<Run> = {}): Run => ({
  id: 'w.r1',
  subtree: 'w',
  pid: 11,
  stamp: { commit: 'abc' },
  startedAt: '2026-01-01T00:01:00Z',
  mainChecks: [],
  cost: 0,
  arbiter: { gap: 0, dispute: 0 },
  ...fields,
})
const board = (fields: Partial<BoardView> = {}): BoardView => ({
  tickets: [],
  runs: [],
  plans: [],
  liveRuns: [],
  livePlans: [],
  obligations: [],
  decisions: [],
  pulsing: [],
  setAside: [],
  target: null,
  ...fields,
})

test('a live plan with no run yet is creating, and it says the step it reached', () => {
  const view = board({ plans: [plan({ step: 'placing', steps: [{ step: 'placing', at: 'x' }] })], livePlans: ['plan-w'] })
  expect(planCard(view, view.plans[0] as Plan)).toMatchObject({ state: 'creating', detail: 'placing the tickets', live: true })
  const fresh = board({ plans: [plan()], livePlans: ['plan-w'] })
  expect(planCard(fresh, fresh.plans[0] as Plan).detail).toBe('starting')
})

test('a live run with a ticket that is not done is building, and the card counts the tickets', () => {
  const view = board({
    plans: [plan()],
    runs: [run()],
    liveRuns: ['w.r1'],
    livePlans: ['plan-w'],
    tickets: [ticket('w/01', 'done'), ticket('w/02', 'building'), ticket('w/03', 'ready', { archived: { by: 'p', reason: 'x' } })],
  })
  expect(planCard(view, view.plans[0] as Plan)).toMatchObject({ state: 'building', detail: '1 of 2 tickets done', done: 1 })
})

test('every ticket done or archived while the run works is the final check', () => {
  const view = board({
    plans: [plan()],
    runs: [run()],
    liveRuns: ['w.r1'],
    tickets: [ticket('w/01', 'done')],
  })
  expect(planCard(view, view.plans[0] as Plan)).toMatchObject({ state: 'final-check', detail: '1 of 1 ticket done, the final held-out run works' })
})

test('the card is done when the run has ended, also when the plan wrote no end', () => {
  const view = board({ plans: [plan()], runs: [run({ endedAt: '2026-01-01T02:00:00Z', gate: 'open' })], tickets: [ticket('w/01', 'done')] })
  expect(planCard(view, view.plans[0] as Plan)).toMatchObject({ state: 'done', gate: 'open', live: false })
})

test('a plan that ended ok is done, and one that ended failed or stopped is stopped with its reason', () => {
  const ok = board({ plans: [plan({ pid: null, endedAt: '2026-01-01T03:00:00Z', result: 'ok', reason: 'fine' })] })
  expect(planCard(ok, ok.plans[0] as Plan).state).toBe('done')
  const failed = board({ plans: [plan({ pid: null, endedAt: '2026-01-01T03:00:00Z', result: 'failed', reason: 'w/01: a check failed' })] })
  expect(planCard(failed, failed.plans[0] as Plan)).toMatchObject({
    state: 'stopped',
    reason: 'w/01: a check failed',
    detail: 'no ticket was placed',
  })
  const stopped = board({
    plans: [plan({ pid: null, endedAt: '2026-01-01T03:00:00Z', result: 'stopped', reason: 'stopped by a person' })],
    tickets: [ticket('w/01', 'ready')],
  })
  expect(planCard(stopped, stopped.plans[0] as Plan)).toMatchObject({ state: 'stopped', reason: 'stopped by a person', detail: '0 of 1 ticket done' })
})

test('a plan whose process is gone with no end is stopped', () => {
  const view = board({ plans: [plan()], tickets: [ticket('w/01', 'building')] })
  expect(planCard(view, view.plans[0] as Plan)).toMatchObject({ state: 'stopped', reason: 'its process is gone and wrote no end', live: false })
  const empty = board({ plans: [plan()] })
  expect(planCard(empty, empty.plans[0] as Plan).detail).toBe('no ticket was placed')
})

test('a run of an earlier plan does not end the plan that started after it', () => {
  const view = board({ plans: [plan({ startedAt: '2026-01-02T00:00:00Z' })], runs: [run({ endedAt: '2026-01-01T02:00:00Z' })] })
  expect(planCard(view, view.plans[0] as Plan).state).toBe('stopped')
})

test('a stopped plan that a resume ended is done', () => {
  const view = board({
    plans: [plan({ pid: null, endedAt: '2026-01-01T03:00:00Z', result: 'stopped', reason: 'stopped by a person' })],
    runs: [run({ endedAt: '2026-01-01T05:00:00Z' })],
  })
  expect(planCard(view, view.plans[0] as Plan).state).toBe('done')
})

test('a card shows its stop only while it creates, builds or checks, and the cards come in plan order', () => {
  const view = board({
    plans: [plan(), plan({ id: 'plan-x', subtree: 'x', pid: null, endedAt: '2026-01-01T03:00:00Z', result: 'ok', reason: 'fine' })],
    livePlans: ['plan-w'],
  })
  const cards = planCards(view)
  expect(cards.map((card) => card.plan.id)).toEqual(['plan-w', 'plan-x'])
  expect(cards.map(canStop)).toEqual([true, false])
})

test('a ticket links to the plan that placed it, or to the plan of its subtree', () => {
  const view = board({ plans: [plan(), plan({ id: 'plan-v', subtree: 'v' })] })
  expect(planOfTicket(view, ticket('w/01', 'ready', { plan: 'plan-v' }))?.id).toBe('plan-v')
  expect(planOfTicket(view, ticket('w/01', 'ready'))?.id).toBe('plan-w')
  expect(planOfTicket(view, ticket('z/01', 'ready'))).toBeUndefined()
})

test('the address of a plan card holds its id, and the hash gives the id back', () => {
  expect(planAddress('board', 'plan-w')).toBe('/board#plan-w')
  expect(planOfHash('#plan-w')).toBe('plan-w')
  expect(planOfHash('#other')).toBeUndefined()
  expect(planOfHash('')).toBeUndefined()
})

test('the gate line says G2 is open with the operation that passes it, or who approved it', () => {
  const open = board({ plans: [plan()], runs: [run({ gate: 'open' })] })
  expect(gateLine(planCard(open, open.plans[0] as Plan))).toContain('G2 is open')
  const approved = board({ plans: [plan()], runs: [run({ gate: 'approved', approvedBy: 'person:eryk' })] })
  expect(gateLine(planCard(approved, approved.plans[0] as Plan))).toBe('G2 is approved by person:eryk')
  const none = board({ plans: [plan()], runs: [run()] })
  expect(gateLine(planCard(none, none.plans[0] as Plan))).toBeNull()
  expect(gateLine(planCard(board({ plans: [plan()] }), plan()))).toBeNull()
})

test('the log of a plan lists its start, its steps and its end', () => {
  const lines = planLog(
    plan({
      stamp: { commit: 'abcdef0123', changes: 'h1' },
      steps: [{ step: 'ticket writer', at: 'b' }],
      endedAt: 'c',
      result: 'failed',
      reason: 'no ticket',
    }),
  )
  expect(lines.map((line) => line.text)).toEqual([
    'started on commit abcdef01 with changes h1',
    'step: writing the tickets',
    'ended failed: no ticket',
  ])
  expect(planLog(plan()).map((line) => line.text)).toEqual(['started on commit abcdef01'])
  expect(planLog(plan({ endedAt: 'c', result: 'ok' })).at(-1)?.text).toBe('ended ok: ')
})
