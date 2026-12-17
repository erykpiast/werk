import { expect, test } from 'bun:test'
import type { BoardView, Column, DrawerBuild, DrawerStep, Ticket, TicketDetail } from '@werk/wire'
import { ago, failureOf, passTabs, selectedTab, ticketStatus, wallText } from './ticket-view.ts'

const T0 = Date.parse('2026-01-01T00:00:00Z')
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString()
const NOW = T0 + 3 * 3600_000 + 10_000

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
const view = (tickets: Ticket[], pulsing: string[] = []): BoardView => ({
  tickets,
  runs: [],
  plans: [],
  liveRuns: [],
  livePlans: [],
  obligations: [],
  decisions: [],
  pulsing,
  setAside: [],
  target: null,
})

const step = (
  build: number,
  id: string,
  kind: string,
  label: string,
  from: number,
  to: number | undefined,
  fields: Partial<DrawerStep> = {},
): DrawerStep => ({
  id: `w-01.b${build}.${id}`,
  kind,
  label,
  startedAt: at(from),
  ...(to === undefined ? {} : { endedAt: at(to), wallMs: (to - from) * 1000, result: 'green' }),
  ...fields,
})
const pass = (build: number, n: number, from: number, to: number | undefined, fields: Partial<DrawerStep> = {}) =>
  step(build, `p${n}`, 'pass', `pass ${n}`, from, to, fields)
const built = (n: number, steps: DrawerStep[], fields: Partial<DrawerBuild> = {}): DrawerBuild => ({
  n,
  startedAt: at(0),
  steps,
  grades: [],
  ...fields,
})
const detail = (builds: DrawerBuild[], fields: Partial<TicketDetail> = {}): TicketDetail => ({
  id: 'w/01',
  brief: null,
  log: [],
  decisions: { started: true, cards: [], followed: [] },
  since: at(0),
  builds,
  ...fields,
})

test('the first build failed and the second passed: tab 1 - 1 is red, 2 - 1 is green, and a gap opens the second build', () => {
  const builds = [
    built(1, [pass(1, 1, 0, 10, { result: 'red', gate: 'check', cause: 'code' })], { endedAt: at(11), result: 'red' }),
    built(2, [pass(2, 1, 20, 30)], { endedAt: at(31), result: 'green' }),
  ]
  const tabs = passTabs(builds, false)
  expect(tabs.map((tab) => [tab.label, tab.state, tab.gap])).toEqual([
    ['1 - 1', 'failed', false],
    ['2 - 1', 'passed', true],
  ])
})

test('a pass is running only while the builder session is live, a red pass of a class that costs no pass is free, and a pass with no end is not started', () => {
  const builds = [built(1, [pass(1, 1, 0, 10, { result: 'red', gate: 'check', cause: 'env' }), pass(1, 2, 20, undefined), pass(1, 3, 40, undefined)])]
  expect(passTabs(builds, true).map((tab) => tab.state)).toEqual(['free', 'not-started', 'running'])
  expect(passTabs(builds, false).map((tab) => tab.state)).toEqual(['free', 'not-started', 'not-started'])
})

test('a pass that only its steps name still has a tab', () => {
  const builds = [built(1, [step(1, 'p4.check-lint', 'check', 'make lint', 0, 1, { pass: 4 })])]
  expect(passTabs(builds, false).map((tab) => tab.label)).toEqual(['1 - 4'])
})

test('the running pass is selected first, else the last, and a choice that is still there stays', () => {
  const builds = [built(1, [pass(1, 1, 0, 10), pass(1, 2, 20, undefined)])]
  const live = passTabs(builds, true)
  expect(selectedTab(live, undefined)?.label).toBe('1 - 2')
  expect(selectedTab(live, '1 - 1')?.label).toBe('1 - 1')
  expect(selectedTab(live, '9 - 9')?.label).toBe('1 - 2')
  const idle = passTabs([built(1, [pass(1, 1, 0, 10), pass(1, 2, 20, 30)])], false)
  expect(selectedTab(idle, undefined)?.label).toBe('1 - 2')
  expect(selectedTab([], undefined)).toBeUndefined()
})

test('the time since a move reads in the largest whole unit', () => {
  const base = T0
  expect(ago(at(0), base + 20_000)).toBe('just now')
  expect(ago(at(0), base + 5 * 60_000)).toBe('5 min ago')
  expect(ago(at(0), base + 3 * 3600_000)).toBe('3 h ago')
  expect(ago(at(0), base + 50 * 3600_000)).toBe('2 days ago')
  expect(ago('', base)).toBe('')
  expect(ago(at(0), Number.NaN)).toBe('')
})

test('the wall time of a box reads in milliseconds, seconds or minutes', () => {
  expect(wallText(420)).toBe('420 ms')
  expect(wallText(1500)).toBe('1.5 s')
  expect(wallText(125_000)).toBe('2 min 5 s')
})

const failedAtLint = (): DrawerBuild =>
  built(
    1,
    [
      pass(1, 1, 0, 100, { result: 'red', gate: 'check', cause: 'code' }),
      step(1, 'p1.check-lint', 'check', 'make lint', 10, 20, { parent: 'w-01.b1.p1', pass: 1, result: 'red', gate: 'check' }),
      pass(1, 2, 200, 300, { result: 'red', gate: 'grader', cause: 'judge' }),
      step(1, 'p2.check-lint', 'check', 'make lint', 210, 220, { parent: 'w-01.b1.p2', pass: 2 }),
      step(1, 'p2.grade', 'grade', 'grade', 230, 250, { parent: 'w-01.b1.p2', pass: 2, result: 'red', gate: 'grader', cause: 'judge' }),
    ],
    {
      endedAt: at(301),
      result: 'red',
      grades: [
        {
          pass: 2,
          lines: [
            { item: 'card:ui-filter-order', score: 2, gap: 'g', decision: false, regression: false, passed: false },
            { item: 'criterion-1', score: 4, gap: '', decision: false, regression: false, passed: true },
          ],
          missing: [],
        },
      ],
    },
  )

test('a failed ticket is red and names the failed pass, the gate and the card, with the earlier pass on the second line', () => {
  const t = ticket('w/01', 'ready', { reason: '' })
  const status = ticketStatus(view([t]), t, detail([failedAtLint()]), NOW)
  expect(status.tone).toBe('failed')
  expect(status.headline).toBe('Failed at 1 - 2: grader gap on #ui-filter-order')
  expect(status.detail).toBe('Gate: grader. 1 - 1 stopped at check lint red. Failed 3 h ago.')
})

test('a ticket parked at its cap is red with the pass, the gate and the check, and the park reason on the second line', () => {
  const build = built(
    1,
    [
      pass(1, 5, 0, 100, { result: 'red', gate: 'check', cause: 'code' }),
      step(1, 'p5.check-lint', 'check', 'make lint', 10, 20, { parent: 'w-01.b1.p5', pass: 5, result: 'red', gate: 'check' }),
    ],
    { endedAt: at(101), result: 'red', gate: 'build', cause: 'code' },
  )
  const t = ticket('w/01', 'blocked', { reason: 'stuck: 5 failed passes use the retry cap' })
  const status = ticketStatus(view([t]), t, detail([build]), NOW)
  expect(status.tone).toBe('failed')
  expect(status.headline).toBe('Failed at 1 - 5: check lint red')
  expect(status.detail).toContain('Gate: check.')
  expect(status.detail).toContain('stuck: 5 failed passes use the retry cap.')
})

test('a stop, and a build that ends outside its code, are not red', () => {
  const t = ticket('w/01', 'ready')
  const stopped = built(1, [pass(1, 1, 0, 10)], { endedAt: at(11), result: 'stopped' })
  expect(ticketStatus(view([t]), t, detail([stopped]), NOW).tone).toBe('plain')
  const outside = built(1, [pass(1, 1, 0, 10)], { endedAt: at(11), result: 'red', gate: 'build', cause: 'env' })
  expect(ticketStatus(view([t]), t, detail([outside]), NOW).tone).toBe('plain')
})

test('a new build that started after the failure turns the line blue and names the live pass and its stage', () => {
  const t = ticket('w/01', 'building')
  const second = built(2, [
    pass(2, 1, 400, undefined),
    step(2, 'p1.agent', 'agent', 'builder pass 1', 401, undefined, { parent: 'w-01.b2.p1', pass: 1 }),
  ])
  const status = ticketStatus(view([t], ['w/01']), t, detail([failedAtLint(), second]), NOW)
  expect(status).toMatchObject({ tone: 'building', headline: 'Building 2 - 1: implement' })
  const between = built(2, [pass(2, 1, 400, undefined)])
  expect(ticketStatus(view([t], ['w/01']), t, detail([between]), NOW).headline).toBe('Building 2 - 1: starting')
  expect(ticketStatus(view([t], ['w/01']), t, detail([built(2, [])]), NOW).headline).toBe('Building 2 - 1: the builder starts.')
})

test('a building ticket with no live session or no detail yet falls back to the text of its column', () => {
  const t = ticket('w/01', 'building')
  expect(ticketStatus(view([t]), t, detail([]), NOW).headline).toBe('Building: no builder session runs now.')
  expect(ticketStatus(view([t], ['w/01']), t, undefined, NOW)).toEqual({
    tone: 'building',
    headline: 'Building: a builder session runs now.',
    detail: '',
  })
})

test('a blocked ticket names its open blockers with their own state, and a blocked ticket with none gives its reason', () => {
  const one = ticket('w/01', 'building')
  const two = ticket('w/02', 'ready')
  const t = ticket('w/03', 'blocked', { blockedBy: ['w/01', 'w/02', 'w/09'], reason: 'waits for w/01' })
  const status = ticketStatus(view([one, two, t]), t, detail([]), NOW)
  expect(status.tone).toBe('blocked')
  expect(status.headline).toBe('Blocked: it waits for w/01 (building), w/02 (ready), w/09 (missing)')
  const marked = ticket('w/04', 'blocked', { reason: 'a cited card changed' })
  expect(ticketStatus(view([marked]), marked, detail([]), NOW).headline).toBe('Blocked: a cited card changed')
  const bare = ticket('w/05', 'blocked')
  expect(ticketStatus(view([bare]), bare, detail([]), NOW).headline).toBe('Blocked.')
})

test('a done ticket is green and names the merge, a merging ticket is blue, an archived or ready ticket is plain', () => {
  const done = ticket('w/01', 'done', { branch: 'werk-build/w-01', reason: 'merged' })
  const status = ticketStatus(view([done]), done, detail([]), NOW)
  expect(status.tone).toBe('done')
  expect(status.detail).toBe('Merged from werk-build/w-01: merged. Done 3 h ago.')
  const bare = ticket('w/02', 'done')
  expect(ticketStatus(view([bare]), bare, undefined, NOW).detail).toBe('Merged: merged.')
  const merging = ticket('w/03', 'merging')
  expect(ticketStatus(view([merging]), merging, detail([]), NOW)).toMatchObject({
    tone: 'building',
    headline: 'Merging: it waits in the merge queue.',
  })
  const archived = ticket('w/04', 'ready', { archived: { by: 'you', reason: 'no longer needed' } })
  expect(ticketStatus(view([archived]), archived, detail([]), NOW)).toMatchObject({ tone: 'plain', headline: 'Archived by you: no longer needed' })
  const ready = ticket('w/05', 'ready')
  expect(ticketStatus(view([ready]), ready, detail([]), NOW).tone).toBe('plain')
})

test('the failed stage names its gate: a check, the grader, a review or visual finding, a held-out step, the builder session, or the pass itself', () => {
  const b = built(1, [
    pass(1, 1, 0, 10, { result: 'red', gate: 'check', cause: 'code' }),
    step(1, 'p1.review', 'review', 'review', 1, 2, { pass: 1, result: 'red', findings: ['- [HIGH] design, a.ts:1: impact. Fix: fix'] }),
    pass(1, 2, 20, 30, { result: 'red', gate: 'check', cause: 'code' }),
    step(1, 'p2.visual', 'visual', 'visual', 21, 22, { pass: 2, result: 'red' }),
    pass(1, 3, 40, 50, { result: 'red', gate: 'held-out', cause: 'code' }),
    step(1, 'p3.held-out', 'held-out', 'held', 41, 42, { pass: 3, result: 'red', gate: 'held-out' }),
    pass(1, 4, 60, 70, { result: 'red', gate: 'agent', cause: 'silent' }),
    step(1, 'p4.agent', 'agent', 'builder', 61, 62, { pass: 4, result: 'red', cause: 'died' }),
    pass(1, 5, 80, 90, { result: 'red', gate: 'merge', cause: 'conflict' }),
    pass(1, 6, 100, 110, { result: 'red' }),
    pass(1, 7, 120, 130, { result: 'red', gate: 'check', cause: 'code' }),
    step(1, 'p7.merge', 'merge', 'merge of w/01', 121, 122, { pass: 7, result: 'red', gate: 'merge' }),
    pass(1, 8, 140, 150, { result: 'red', gate: 'grader', cause: 'judge' }),
    step(1, 'p8.grade', 'grade', 'grade', 141, 142, { pass: 8, result: 'red' }),
  ])
  expect(failureOf(b, 1)).toEqual({ gate: 'review', what: 'review finding, HIGH design' })
  expect(failureOf(b, 2)).toEqual({ gate: 'visual', what: 'visual judge finding' })
  expect(failureOf(b, 3)).toEqual({ gate: 'held-out', what: 'a held-out step red' })
  expect(failureOf(b, 4)).toEqual({ gate: 'agent', what: 'the builder session died' })
  expect(failureOf(b, 5)).toEqual({ gate: 'merge', what: 'merge conflict' })
  expect(failureOf(b, 6)).toEqual({ gate: 'pass', what: 'it ended red' })
  expect(failureOf(b, 7)).toEqual({ gate: 'merge', what: 'merge of w/01 red' })
  expect(failureOf(b, 8)).toEqual({ gate: 'grader', what: 'grader gap' })
})
