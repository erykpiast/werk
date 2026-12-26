// The rules of #ms-replay: the replay set, the variants, an attempt's record and the comparison.
import { describe, expect, test } from 'bun:test'
import type { PipelineEvent } from './pipeline.ts'
import {
  addToSet,
  attemptRecord,
  compareReplays,
  DEFAULT_SETTINGS,
  dropFromSet,
  MAX_SET,
  MIN_SET,
  parseVariant,
  renderComparison,
  renderSet,
  replayAttempts,
  setRefusal,
  settingsText,
  spread,
  startOf,
  type ReplayAttempt,
  type ReplayTicket,
} from './replay.ts'

const entry = (ticket: string, o: Partial<ReplayTicket> = {}): ReplayTicket => ({
  ticket,
  run: 'r1',
  title: `Ticket ${ticket}`,
  source: 'board',
  start: 'a'.repeat(40),
  merge: 'b'.repeat(40),
  logSeq: 10,
  text: '# T',
  steps: { '01': 'Given x' },
  size: 2,
  at: '2026-12-01T00:00:00.000Z',
  ...o,
})

let seq = 0
const ev = (type: string, payload: unknown): PipelineEvent =>
  ({ seq: ++seq, at: new Date(Date.UTC(2026, 11, 1) + seq * 1000).toISOString(), actor: 'agent', type, payload }) as PipelineEvent

const attempt = (variant: string, ticket: string, n: number, o: Partial<ReplayAttempt> = {}): ReplayAttempt => ({
  replay: `${variant}-1`,
  variant,
  settings: DEFAULT_SETTINGS,
  ticket,
  attempt: n,
  start: 'a'.repeat(40),
  build: `replay-${variant}-${ticket}-${n}`,
  result: 'green',
  passes: 1,
  costUsd: 1,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  stages: {},
  ms: 1000,
  fails: 0,
  byCause: {},
  escapes: { heldout: 0, failed: [], notRun: 0 },
  dir: '/tmp/x',
  ...o,
})

describe('parseVariant', () => {
  test('no flags give the settings werk run starts a build with', () => {
    expect(parseVariant({})).toEqual(DEFAULT_SETTINGS)
  })

  test('each flag sets its setting; the cap is whole and at most 10', () => {
    const s = parseVariant({
      cap: '4.7',
      'pass-timeout': '900',
      silence: '30',
      'check-timeout': '120',
      progress: '200',
      'classify-timeout': '20',
      inflight: '90',
      'money-ceiling': '5',
      'no-asks': true,
    })
    expect(s).toEqual({
      cap: 4,
      passTimeoutSec: 900,
      silenceSec: 30,
      checkTimeoutSec: 120,
      progressSec: 200,
      classifyTimeoutSec: 20,
      inflightSec: 90,
      moneyCeilingUsd: 5,
      asks: false,
    })
    expect(parseVariant({ cap: '40' }).cap).toBe(10)
  })

  test('--final names the final reviews, or none', () => {
    expect(parseVariant({ final: 'review' }).finalGates).toEqual(['review'])
    expect(parseVariant({ final: 'visual,review,visual' }).finalGates).toEqual(['visual', 'review'])
    expect(parseVariant({ final: 'none' }).finalGates).toEqual([])
    expect(() => parseVariant({ final: 'lint' })).toThrow('--final takes review, visual or none')
    expect(() => parseVariant({ final: true })).toThrow('--final takes')
  })

  test('an unknown flag and a value that is not a positive number are refused', () => {
    expect(() => parseVariant({ model: 'opus' })).toThrow('a variant does not take --model')
    expect(() => parseVariant({ cap: 'many' })).toThrow('--cap needs a positive number, not "many"')
    expect(() => parseVariant({ silence: '0' })).toThrow('--silence needs a positive number')
    expect(() => parseVariant({ silence: true })).toThrow('--silence needs a positive number')
  })
})

describe('settingsText', () => {
  test('names only what differs from the defaults', () => {
    expect(settingsText(DEFAULT_SETTINGS)).toBe('(defaults)')
    expect(settingsText(parseVariant({ cap: '3', 'no-asks': true, final: 'none', 'money-ceiling': '2' }))).toBe(
      '--cap 3 --money-ceiling 2 --no-asks --final none',
    )
    expect(settingsText(parseVariant({ final: 'review' }))).toBe('--final review')
  })
})

describe('the replay set', () => {
  test('a ticket joins once, and the set stops at its upper bound', () => {
    const one = addToSet({ tickets: [] }, entry('r1/01'))
    expect(one.tickets.map((t) => t.ticket)).toEqual(['r1/01'])
    expect(() => addToSet(one, entry('r1/01'))).toThrow('r1/01 is in the replay set already')
    let full = { tickets: [] as ReplayTicket[] }
    for (let i = 0; i < MAX_SET; i++) full = addToSet(full, entry(`r1/${i}`))
    expect(() => addToSet(full, entry('r1/x'))).toThrow(`holds ${MAX_SET} tickets`)
  })

  test('a ticket leaves by its id', () => {
    const set = { tickets: [entry('r1/01'), entry('r1/02')] }
    expect(dropFromSet(set, 'r1/01').tickets.map((t) => t.ticket)).toEqual(['r1/02'])
    expect(() => dropFromSet(set, 'r1/09')).toThrow('r1/09 is not in the replay set')
  })

  test('a run needs 10 to 20 tickets', () => {
    const of = (n: number) => ({ tickets: Array.from({ length: n }, (_, i) => entry(`r1/${i}`)) })
    expect(setRefusal(of(1))).toBe(`the replay set holds 1 ticket; a replay needs ${MIN_SET} to ${MAX_SET}`)
    expect(setRefusal(of(9))).toContain('holds 9 tickets')
    expect(setRefusal(of(MIN_SET))).toBeUndefined()
    expect(setRefusal(of(MAX_SET))).toBeUndefined()
    expect(setRefusal(of(MAX_SET + 1))).toContain(`holds ${MAX_SET + 1} tickets`)
  })

  test('the list shows each ticket with its start, size and steps, and says when the set is too small', () => {
    expect(renderSet({ tickets: [] })[0]).toContain('The replay set is empty')
    const lines = renderSet({ tickets: [entry('r1/01', { start: '0123456789abcdef', size: 3 })] })
    expect(lines[0]).toBe(`1 tickets in the replay set (the replay set holds 1 ticket; a replay needs ${MIN_SET} to ${MAX_SET})`)
    expect(lines[1]).toBe('  r1/01  0123456789   3 stories  1 steps files  Ticket r1/01')
    const ok = renderSet({ tickets: Array.from({ length: MIN_SET }, (_, i) => entry(`r1/${i}`)) })
    expect(ok[0]).toBe(`${MIN_SET} tickets in the replay set`)
  })
})

describe('startOf', () => {
  test("a merge commit's first parent is the start", () => {
    expect(
      startOf([
        { sha: 'm', parents: 2, own: true },
        { sha: 'p', parents: 1, own: false },
      ]),
    ).toBe('p')
  })

  test("a fast-forward starts at the newest commit that is not the ticket's own", () => {
    expect(
      startOf([
        { sha: 'c2', parents: 1, own: true },
        { sha: 'c1', parents: 1, own: true },
        { sha: 'm0', parents: 2, own: false },
      ]),
    ).toBe('m0')
  })

  test('no chain, or no commit before the ticket, has no start', () => {
    expect(startOf([])).toBeUndefined()
    expect(startOf([{ sha: 'm', parents: 2, own: true }])).toBeUndefined()
    expect(startOf([{ sha: 'c', parents: 1, own: true }])).toBeUndefined()
  })
})

describe('spread', () => {
  test('median, p90, minimum and maximum, and zeros for nothing', () => {
    expect(spread([])).toEqual({ n: 0, min: 0, median: 0, p90: 0, max: 0 })
    expect(spread([3, 1, 2])).toEqual({ n: 3, min: 1, median: 2, p90: 3, max: 3 })
    expect(spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toMatchObject({ median: 5, p90: 9, max: 10 })
  })
})

describe('attemptRecord', () => {
  const base = {
    replay: 'v-1',
    variant: 'v',
    settings: DEFAULT_SETTINGS,
    ticket: 'r1/01',
    attempt: 1,
    start: 'a'.repeat(40),
    build: 'B',
    passes: 2,
    ms: 5,
    dir: '/tmp/a',
  }
  const session = (name: string, costUsd?: number, pass?: number) =>
    ev('step.ended', {
      build: 'B',
      ticket: 'r1/01',
      step: 'session',
      name,
      pass,
      ms: 1,
      result: 'ok',
      ...(costUsd !== undefined ? { costUsd, tokens: { input: 10, output: 1, cacheRead: 0, cacheWrite: 0 } } : {}),
    })
  const pass = (n: number, green: boolean, extra: Record<string, unknown> = {}) => [
    ev('step.started', { build: 'B', ticket: 'r1/01', step: 'pass', pass: n }),
    ev('step.ended', {
      build: 'B',
      ticket: 'r1/01',
      step: 'pass',
      pass: n,
      ms: 1,
      result: green ? 'green' : 'red',
      pass_end: { green, ...extra },
    }),
  ]

  test('sums every session into cost, tokens and stages, and folds the fails by cause', () => {
    const events = [
      ev('step.started', { build: 'B', ticket: 'r1/01', step: 'build', cap: 10 }),
      session('pass-1', 0.5, 1),
      session('grade-1', 0.25, 1),
      ...pass(1, false, { gate: { gate: 'check', name: 'make test' } }),
      session('pass-2', 0.5, 2),
      session('heldout-binder-replay', 0.1),
      session('no-usage'),
      ...pass(2, true, { causeOfLast: { cause: 'builder-error', why: 'typo' } }),
      ev('step.ended', { stage: 'plan', step: 'plan', subtree: 'x', plan: 1, ms: 1, result: 'ok' }),
    ]
    const r = attemptRecord({ ...base, result: 'green', events, verdicts: [{ id: '01.1', result: 'pass', detail: '' }] })
    expect(r.costUsd).toBeCloseTo(1.35, 5)
    expect(r.tokens).toEqual({ input: 40, output: 4, cacheRead: 0, cacheWrite: 0 })
    expect(r.stages).toEqual({ build: 1, grader: 0.25, 'heldout-binder': 0.1, 'no-usage': 0 })
    expect(r.fails).toBe(1)
    expect(r.byCause).toEqual({ 'builder-error': 1 })
    expect(r.escapes).toEqual({ heldout: 0, failed: [], notRun: 0 })
    expect(r).not.toHaveProperty('events')
    expect(r).not.toHaveProperty('verdicts')
  })

  test('a red held-out step on a green attempt is an escape; a step the binder could not run is not', () => {
    const r = attemptRecord({
      ...base,
      result: 'green',
      events: [],
      verdicts: [
        { id: '01.1', result: 'fail', detail: '' },
        { id: '01.2', result: 'binder-error', detail: '' },
        { id: '01.3', result: 'unbuilt', detail: '' },
        { id: '01.4', result: 'pass', detail: '' },
      ],
    })
    expect(r.escapes).toEqual({ heldout: 1, failed: ['01.1'], notRun: 2 })
  })

  test('an attempt that did not end green has no escapes record', () => {
    expect(attemptRecord({ ...base, result: 'cap', events: [] }).escapes).toBeNull()
    expect(attemptRecord({ ...base, result: 'red', events: [], verdicts: [] }).escapes).toBeNull()
    expect(attemptRecord({ ...base, result: 'green', events: [] }).escapes).toBeNull()
  })
})

describe('compareReplays', () => {
  test('reads only replay records from the log', () => {
    const events = [
      ev('step.ended', { build: 'B', ticket: 't', step: 'session', ms: 1, result: 'ok' }),
      ev('replay.attempt', attempt('a', 't', 1)),
    ]
    expect(replayAttempts(events).map((r) => r.variant)).toEqual(['a'])
  })

  test('each variant gets cost, fails by cause and escapes as a spread across attempts', () => {
    const events = [
      ev('replay.attempt', attempt('a', 't1', 1, { costUsd: 1, fails: 0 })),
      ev(
        'replay.attempt',
        attempt('a', 't1', 2, {
          costUsd: 3,
          fails: 2,
          byCause: { 'spec-gap': 1, 'builder-error': 1 },
          escapes: { heldout: 1, failed: ['01.1'], notRun: 0 },
        }),
      ),
      ev(
        'replay.attempt',
        attempt('a', 't1', 3, { costUsd: 2, fails: 1, byCause: { 'spec-gap': 1 }, result: 'cap', escapes: null, passes: 10 }),
      ),
      ev('replay.attempt', attempt('b', 't1', 1, { costUsd: 0.5 })),
      ev('replay.attempt', attempt('b', 't1', 2, { costUsd: 0.7 })),
      ev('replay.attempt', attempt('b', 't1', 3, { costUsd: 0.6 })),
    ]
    const c = compareReplays(events, 'a', 'b')
    expect(c.a).toMatchObject({
      variant: 'a',
      attempts: 3,
      green: 2,
      cost: { n: 3, min: 1, median: 2, max: 3 },
      passes: { min: 1, max: 10 },
      fails: { min: 0, median: 1, max: 2 },
      byCause: { 'spec-gap': 2, 'builder-error': 1 },
      escapes: { n: 2, min: 0, max: 1 },
      escapesTotal: 1,
      replays: ['a-1'],
      settingsDiffer: false,
    })
    expect(c.b).toMatchObject({ attempts: 3, green: 3, cost: { min: 0.5, median: 0.6, max: 0.7 }, escapesTotal: 0 })
    expect(c.tickets).toHaveLength(1)
    expect(c.tickets[0]).toMatchObject({ ticket: 't1', aFew: false, bFew: false, a: { attempts: 3 }, b: { attempts: 3 } })
  })

  test('only the tickets both variants built are compared; the rest are named', () => {
    const events = [
      ev('replay.attempt', attempt('a', 't1', 1, { costUsd: 1 })),
      ev('replay.attempt', attempt('a', 't2', 1, { costUsd: 100 })),
      ev('replay.attempt', attempt('b', 't1', 1, { costUsd: 2 })),
      ev('replay.attempt', attempt('b', 't3', 1, { costUsd: 50 })),
    ]
    const c = compareReplays(events, 'a', 'b')
    expect(c.a.cost.max).toBe(1)
    expect(c.b.cost.max).toBe(2)
    expect(c.onlyA).toEqual(['t2'])
    expect(c.onlyB).toEqual(['t3'])
    expect(c.tickets[0]).toMatchObject({ ticket: 't1', aFew: true, bFew: true })
  })

  test('stopped and refused attempts are no evidence; a replay filter keeps only its runs', () => {
    const events = [
      ev('replay.attempt', attempt('a', 't1', 1, { costUsd: 1 })),
      ev('replay.attempt', attempt('a', 't1', 2, { costUsd: 9, result: 'stopped' })),
      ev('replay.attempt', attempt('a', 't1', 3, { costUsd: 9, result: 'refused' })),
      ev('replay.attempt', attempt('a', 't1', 4, { costUsd: 5, replay: 'a-2' })),
      ev('replay.attempt', attempt('b', 't1', 1, { costUsd: 2 })),
    ]
    expect(compareReplays(events, 'a', 'b').a).toMatchObject({ attempts: 2, replays: ['a-1', 'a-2'] })
    expect(compareReplays(events, 'a', 'b', { replays: ['a-1', 'b-1'] }).a).toMatchObject({ attempts: 1, cost: { max: 1 } })
  })

  test('a variant whose settings changed between replays is flagged', () => {
    const events = [
      ev('replay.attempt', attempt('a', 't1', 1)),
      ev('replay.attempt', attempt('a', 't1', 2, { settings: { ...DEFAULT_SETTINGS, cap: 3 } })),
      ev('replay.attempt', attempt('b', 't1', 1)),
    ]
    const c = compareReplays(events, 'a', 'b')
    expect(c.a.settingsDiffer).toBe(true)
    expect(c.a.settings?.cap).toBe(3)
    expect(renderComparison(c).join('\n')).toContain('the attempts ran with different settings')
  })
})

describe('renderComparison', () => {
  test('says so when there is nothing to compare', () => {
    expect(renderComparison(compareReplays([], 'a', 'b'))).toEqual(['No replay attempts of a or b on the same tickets.'])
  })

  test('prints each side, the per-ticket rows, the short tickets and the left-out tickets', () => {
    const events = [
      ev('replay.attempt', attempt('a', 't1', 1, { costUsd: 1, byCause: { 'spec-gap': 2 }, fails: 2 })),
      ev('replay.attempt', attempt('a', 't1', 2, { costUsd: 2 })),
      ev('replay.attempt', attempt('a', 't1', 3, { costUsd: 3 })),
      ev('replay.attempt', attempt('a', 't9', 1)),
      ev(
        'replay.attempt',
        attempt('b', 't1', 1, {
          costUsd: 0.5,
          settings: parseVariant({ cap: '3' }),
          escapes: { heldout: 2, failed: ['1', '2'], notRun: 0 },
        }),
      ),
      ev('replay.attempt', attempt('b', 't8', 1, { settings: parseVariant({ cap: '3' }) })),
    ]
    const text = renderComparison(compareReplays(events, 'a', 'b')).join('\n')
    expect(text).toContain('Replay comparison over 1 tickets both variants built')
    expect(text).toContain('a  ((defaults); replays a-1)')
    expect(text).toContain('b  (--cap 3; replays b-1)')
    expect(text).toContain('cost per attempt: median $2.00, p90 $3.00, range $1.00–$3.00')
    expect(text).toContain('fails per attempt: median 0, p90 2, range 0–2; by cause: spec-gap 2')
    expect(text).toContain('by cause: none')
    expect(text).toContain('held-out escapes per green attempt: median 2, p90 2, range 2–2; total 2')
    expect(text).toContain('t1      3x  $2.00 ($1.00–$3.00) green 3 fails 0 esc 0  |  1x! $0.50 ($0.50–$0.50) green 1 fails 0 esc 2')
    expect(text).toContain('! marks a ticket with fewer than 3 attempts')
    expect(text).toContain('built only by a, left out: t9')
    expect(text).toContain('built only by b, left out: t8')
  })

  test('a side with no attempts on shared tickets prints none', () => {
    const events = [ev('replay.attempt', attempt('a', 't1', 1))]
    const text = renderComparison(compareReplays(events, 'a', 'b')).join('\n')
    expect(text).toContain('b  (no attempts; replays none)')
    expect(text).toContain('cost per attempt: none')
  })
})
