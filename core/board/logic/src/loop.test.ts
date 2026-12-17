import { expect, test } from 'bun:test'
import type { BoardEvent } from './events.ts'
import { boardView, foldBoard, refusal } from './fold.ts'

const at = '2026-01-01T00:00:00Z'
const ev = (type: string, fields: Record<string, unknown>, actor = 'agent'): BoardEvent => ({ type, at, actor, ...fields })
const planned = (id: string, blockedBy: string[] = []) => ev('board:planned', { id, title: id, blockedBy })
const moved = (id: string, to: string, maker: string, extra: Record<string, unknown> = {}) =>
  ev('board:moved', { id, to, maker, reason: '', ...extra })
const runStarted = (run = 'w-r1', pid = 100) => ev('board:run-started', { run, subtree: 'w', pid, commit: 'abc' })

const building = [planned('w/01'), runStarted(), moved('w/01', 'building', 'trigger')]

test('a run start names its process and stamp, a second start of an open run is a resume, and a run that ended cannot start again', () => {
  const s = foldBoard([runStarted('w-r1', 100), ev('board:run-stopped', { run: 'w-r1', reason: 'a person stopped it' }), runStarted('w-r1', 200)])
  expect(s.runs.get('w-r1')).toMatchObject({ subtree: 'w', pid: 200, stamp: { commit: 'abc' } })
  expect(s.runs.get('w-r1')?.stopped).toBeUndefined()
  const ended = foldBoard([runStarted(), ev('board:run-ended', { run: 'w-r1', digest: 'd' }), runStarted('w-r1', 300)])
  expect(ended.setAside).toEqual([{ line: 3, type: 'board:run-started', why: 'run w-r1 ended already' }])
  const other = foldBoard([runStarted(), ev('board:run-started', { run: 'w-r1', subtree: 'x', pid: 1, commit: 'c' })])
  expect(other.setAside[0]?.why).toContain('builds w, not x')
})

test('a run start without a process, a stamp or a subtree is set aside', () => {
  const s = foldBoard([
    ev('board:run-started', { run: 'r', subtree: 'w', pid: 0, commit: 'c' }),
    ev('board:run-started', { run: 'r', subtree: 'w', pid: 1 }),
    ev('board:run-started', { run: 'r', pid: 1, commit: 'c' }),
    ev('board:run-started', { subtree: 'w', pid: 1, commit: 'c' }),
    ev('board:run-started', { run: 'r', subtree: 'w', pid: 1, commit: 'c', changes: 3 }),
  ])
  expect(s.runs.size).toBe(0)
  expect(s.setAside.length).toBe(5)
})

test('a stop clears the process, an end opens G2 with the digest, and only the person approves it', () => {
  const s = foldBoard([runStarted(), ev('board:run-stopped', { run: 'w-r1', reason: 'stopped' })])
  expect(s.runs.get('w-r1')).toMatchObject({ pid: null, stopped: 'stopped' })
  const end = ev('board:run-ended', { run: 'w-r1', digest: 'the digest' })
  const ended = foldBoard([runStarted(), end])
  expect(ended.runs.get('w-r1')).toMatchObject({ pid: null, digest: 'the digest', gate: 'open' })
  expect(refusal(ended, ev('board:gate-approved', { run: 'w-r1' }, 'agent'))).toContain('only the person approves a gate')
  expect(refusal(ended, ev('board:gate-approved', { run: 'w-r1' }, 'you'))).toContain('only the person approves a gate')
  const approved = foldBoard([runStarted(), end, ev('board:gate-approved', { run: 'w-r1' }, 'person:eryk')])
  expect(approved.runs.get('w-r1')).toMatchObject({ gate: 'approved', approvedBy: 'person:eryk' })
  expect(refusal(approved, ev('board:gate-approved', { run: 'w-r1' }, 'person:eryk'))).toContain('approved already')
})

test('G2 is not open before the run ends, and an end or stop of a run that is unknown or ended is refused', () => {
  const s = foldBoard([runStarted()])
  expect(refusal(s, ev('board:gate-approved', { run: 'w-r1' }, 'person:eryk'))).toContain('not open')
  expect(refusal(s, ev('board:run-ended', { run: 'w-r1', digest: ' ' }))).toContain('digest')
  expect(refusal(s, ev('board:run-ended', { run: 'nope', digest: 'd' }))).toContain('no run nope')
  expect(refusal(s, ev('board:run-stopped', { run: 'w-r1' }))).toContain('reason')
  const ended = foldBoard([runStarted(), ev('board:run-ended', { run: 'w-r1', digest: 'd' })])
  expect(refusal(ended, ev('board:run-ended', { run: 'w-r1', digest: 'd' }))).toContain('ended already')
  expect(refusal(ended, ev('board:run-stopped', { run: 'w-r1', reason: 'r' }))).toContain('ended already')
})

test('a build, its passes and their cost count on the ticket, and only a red pass of a counted class costs a pass of the cap', () => {
  const pass = (n: number, result: string, extra: Record<string, unknown> = {}) => ev('board:pass-ended', { id: 'w/01', pass: n, result, ...extra })
  const s = foldBoard([
    ...building,
    ev('board:build-started', { id: 'w/01', run: 'w-r1', branch: 'b' }),
    pass(1, 'red', { class: 'code', cost: 0.5 }),
    pass(2, 'red', { class: 'infra', cost: 0.25 }),
    pass(3, 'green', { cost: 1 }),
  ])
  expect(s.tickets.get('w/01')).toMatchObject({ builds: 1, passes: 3, cost: 1.75, spent: 1, free: 1, branch: 'b' })
  const again = foldBoard([
    ...building,
    ev('board:build-started', { id: 'w/01', run: 'w-r1' }),
    pass(1, 'red', { class: 'env' }),
    ev('board:build-started', { id: 'w/01', run: 'w-r1' }),
  ])
  expect(again.tickets.get('w/01')).toMatchObject({ builds: 2, free: 0, spent: 0, passes: 1 })
})

test('a pass or a build of a ticket that does not build, and a pass with no class or number, are refused', () => {
  const s = foldBoard([planned('w/01'), runStarted()])
  expect(refusal(s, ev('board:build-started', { id: 'w/01', run: 'w-r1' }))).toContain('only a building ticket')
  const b = foldBoard(building)
  expect(refusal(b, ev('board:build-started', { id: 'w/01' }))).toContain('names its run')
  expect(refusal(b, ev('board:build-started', { id: 'w/09', run: 'r' }))).toContain('no ticket w/09')
  expect(refusal(b, ev('board:pass-ended', { id: 'w/01', pass: 0, result: 'green' }))).toContain('has a number')
  expect(refusal(b, ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'maybe' }))).toContain('green or red')
  expect(refusal(b, ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'red' }))).toContain('class')
  expect(refusal(b, ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'green', cost: -1 }))).toContain('dollars')
  expect(refusal(b, ev('board:pass-ended', { pass: 1, result: 'green' }))).toContain('no ticket')
})

test('a ticket pulses only while its session has a start and no end and its process lives', () => {
  const start = ev('board:session-started', { id: 'w/01', session: 's1', pid: 4242, log: 'logs/s1.jsonl' })
  const running = foldBoard([...building, start])
  expect(running.tickets.get('w/01')?.session).toEqual({ id: 's1', pid: 4242, log: 'logs/s1.jsonl' })
  expect(boardView(running, (pid) => pid === 4242).pulsing).toEqual(['w/01'])
  expect(boardView(running, () => false).pulsing).toEqual([])
  expect(boardView(running).pulsing).toEqual([])
  const ended = foldBoard([...building, start, ev('board:session-ended', { id: 'w/01', session: 's1' })])
  expect(ended.tickets.get('w/01')?.session).toBeUndefined()
  expect(boardView(ended, () => true).pulsing).toEqual([])
  const left = foldBoard([...building, start, moved('w/01', 'ready', 'builder-loop')])
  expect(boardView(left, () => true).pulsing).toEqual([])
})

test('a second open session, a session of a ticket that does not build, and an end of another session are refused', () => {
  const start = ev('board:session-started', { id: 'w/01', session: 's1', pid: 4242, log: 'l' })
  const s = foldBoard([...building, start])
  expect(refusal(s, ev('board:session-started', { id: 'w/01', session: 's2', pid: 1, log: 'l' }))).toContain('open session s1')
  expect(refusal(s, ev('board:session-ended', { id: 'w/01', session: 's2' }))).toContain('no open session s2')
  expect(refusal(s, ev('board:session-ended', { session: 's1' }))).toContain('no ticket')
  expect(refusal(s, ev('board:session-ended', { id: 'w/09', session: 's1' }))).toContain('no ticket w/09')
  const ready = foldBoard([planned('w/01')])
  expect(refusal(ready, start)).toContain('only a building ticket')
  for (const bad of [{ session: '' }, { pid: 0 }, { log: ' ' }]) {
    expect(refusal(foldBoard(building), { ...start, ...bad })).toBeDefined()
  }
})

test('a move to building needs every blocker done, and a move to merging carries the branch', () => {
  const blocked = foldBoard([planned('w/01'), planned('w/02', ['w/01'])])
  expect(refusal(blocked, moved('w/02', 'building', 'trigger'))).toBeDefined()
  const s = foldBoard([...building, moved('w/01', 'merging', 'builder-loop', { branch: 'werk/w-01' })])
  expect(s.tickets.get('w/01')).toMatchObject({ column: 'merging', branch: 'werk/w-01' })
  expect(refusal(foldBoard(building), moved('w/01', 'merging', 'builder-loop', { branch: ' ' }))).toBe('the branch is a name')
})

test('freeing a stuck ticket gives it a new budget, and a ticket blocked for another reason keeps its spent passes', () => {
  const red = ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'red', class: 'code' })
  const stuck = [...building, red, moved('w/01', 'blocked', 'builder-loop', { reason: 'stuck: the retry cap' })]
  expect(foldBoard(stuck).tickets.get('w/01')?.spent).toBe(1)
  expect(foldBoard([...stuck, moved('w/01', 'ready', 'agent', { reason: 'freed' })]).tickets.get('w/01')?.spent).toBe(0)
  const other = [
    ...building,
    red,
    moved('w/01', 'blocked', 'builder-loop', { reason: 'waits' }),
    moved('w/01', 'ready', 'agent', { reason: 'freed' }),
  ]
  expect(foldBoard(other).tickets.get('w/01')?.spent).toBe(1)
})

const line = (item: string, score: number, extra: Record<string, unknown> = {}) => ({
  item,
  score,
  gap: score < 3 ? 'a gap' : '',
  decision: false,
  regression: false,
  passed: score >= 3,
  ...extra,
})

test('a grade of a building ticket is kept as its latest grade, and a malformed one is set aside', () => {
  const grade = ev('board:graded', { id: 'w/01', pass: 1, lines: [line('criterion-1', 2), line('scope', 4)], missing: ['card:a'] })
  const s = foldBoard([...building, grade])
  expect(s.tickets.get('w/01')?.lastGrade).toEqual({ pass: 1, lines: [line('criterion-1', 2), line('scope', 4)], missing: ['card:a'] })
  const later = foldBoard([...building, grade, ev('board:graded', { id: 'w/01', pass: 2, lines: [line('scope', 5)], missing: [] })])
  expect(later.tickets.get('w/01')?.lastGrade).toEqual({ pass: 2, lines: [line('scope', 5)], missing: [] })

  const bad = foldBoard([
    ...building,
    ev('board:graded', { id: 'w/01', pass: 0, lines: [], missing: [] }),
    ev('board:graded', { id: 'w/01', pass: 1, lines: [line('x', 9)], missing: [] }),
    ev('board:graded', { id: 'w/01', pass: 1, lines: [], missing: [3] }),
    ev('board:graded', { id: 'w/02', pass: 1, lines: [], missing: [] }),
  ])
  expect(bad.setAside.length).toBe(4)
  expect(bad.tickets.get('w/01')?.lastGrade).toBeUndefined()
})

test('a pass end may name the grade lines that failed it, as text ids', () => {
  const ok = foldBoard([...building, ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'red', class: 'judge', lines: ['criterion-1'] })])
  expect(ok.setAside).toEqual([])
  const bad = foldBoard([...building, ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'red', class: 'judge', lines: [1] })])
  expect(bad.setAside.length).toBe(1)
})

const redPass = (n: number, fingerprint: string, extra: Record<string, unknown> = {}) =>
  ev('board:pass-ended', { id: 'w/01', pass: n, result: 'red', class: 'code', fingerprint, ids: ['test:t:x'], ...extra })

test('the retry cap of a build is recorded at its start, and a build with no cap keeps the default', () => {
  const s = foldBoard([...building, ev('board:build-started', { id: 'w/01', run: 'w-r1', cap: 3 })])
  expect(s.tickets.get('w/01')?.cap).toBe(3)
  expect(refusal(foldBoard(building), ev('board:build-started', { id: 'w/01', run: 'w-r1', cap: 0 }))).toContain('retry cap')
  expect(foldBoard([...building, ev('board:build-started', { id: 'w/01', run: 'w-r1' })]).tickets.get('w/01')?.cap).toBe(5)
})

test('the first repeat of a fingerprint is seen by the next pass, the second ends the build, and a new fingerprint starts again', () => {
  const start = ev('board:build-started', { id: 'w/01', run: 'w-r1' })
  const after = (...events: BoardEvent[]) => foldBoard([...building, start, ...events]).tickets.get('w/01')
  expect(after(redPass(1, 'A'))?.repeat).toBe(0)
  expect(after(redPass(1, 'A'), redPass(2, 'A'))?.repeat).toBe(1)
  expect(after(redPass(1, 'A'), redPass(2, 'A'), redPass(3, 'A'))?.repeat).toBe(2)
  expect(after(redPass(1, 'A'), redPass(2, 'A'), redPass(3, 'B'))?.repeat).toBe(0)
  expect(after(redPass(1, 'A'), redPass(2, 'B'), redPass(3, 'A'))?.repeat).toBe(1)
})

test('only a failure that costs a pass of the cap can repeat, and a free pass leaves the count of repeats as it was', () => {
  const start = ev('board:build-started', { id: 'w/01', run: 'w-r1' })
  const ticket = foldBoard([
    ...building,
    start,
    redPass(1, 'A'),
    redPass(2, 'A'),
    redPass(3, 'A', { class: 'env' }),
    redPass(4, 'A', { class: 'infra' }),
  ]).tickets.get('w/01')
  expect(ticket).toMatchObject({ spent: 2, free: 2, repeat: 1, fingerprints: ['A', 'A'] })
})

test('a repeat counts across every build of the ticket', () => {
  const start = ev('board:build-started', { id: 'w/01', run: 'w-r1' })
  const s = foldBoard([...building, start, redPass(1, 'A'), start, redPass(1, 'A')])
  expect(s.tickets.get('w/01')?.repeat).toBe(1)
})

test('a person who frees a stuck ticket gets a new budget and a new count of repeats, and the spent passes stay in the record', () => {
  const start = ev('board:build-started', { id: 'w/01', run: 'w-r1' })
  const park = moved('w/01', 'blocked', 'builder-loop', { reason: 'stuck: no progress' })
  const stuck = [...building, start, redPass(1, 'A'), redPass(2, 'A'), redPass(3, 'A'), park]
  const freed = foldBoard([...stuck, moved('w/01', 'ready', 'agent', { reason: 'the person looked' })]).tickets.get('w/01')
  expect(freed).toMatchObject({ spent: 0, repeat: 0, fingerprints: [], passes: 3 })
  expect(foldBoard(stuck).tickets.get('w/01')).toMatchObject({ spent: 3, repeat: 2 })
})

test('the red ids of a red pass stay on the ticket with the time, and the tests that a base check masked collect without a repeat', () => {
  const start = ev('board:build-started', { id: 'w/01', run: 'w-r1' })
  const masked = (tests: string[]) =>
    ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'green', masked: [{ check: 'test', tests }], flaky: ['lint'] })
  const s = foldBoard([...building, start, redPass(1, 'A'), masked(['a']), masked(['a', 'b'])]).tickets.get('w/01')
  expect(s?.lastRed).toEqual({ at, ids: ['test:t:x'] })
  expect(s?.masked).toEqual([{ check: 'test', tests: ['a', 'b'] }])
  const b = foldBoard(building)
  expect(refusal(b, ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'green', masked: [{ check: 'test' }] }))).toContain('masked')
  expect(refusal(b, ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'green', flaky: [1] }))).toContain('flaky')
  expect(refusal(b, redPass(1, ' '))).toContain('fingerprint')
  expect(refusal(b, redPass(1, 'A', { ids: [1] }))).toContain('ids')
  expect(refusal(b, redPass(1, 'A', { hint: '' }))).toContain('hint')
})

test('a main-line check counts once for each commit, check and place, and a malformed one is refused', () => {
  const checked = (extra: Record<string, unknown> = {}) =>
    ev('board:main-checked', { run: 'w-r1', commit: 'c1', check: 'test', red: true, seen: 'base', ...extra })
  const s = foldBoard([runStarted(), checked(), checked(), checked({ seen: 'held-out' }), checked({ check: 'lint', red: false })])
  expect(s.runs.get('w-r1')?.mainChecks).toEqual([
    { commit: 'c1', check: 'test', red: true, seen: 'base' },
    { commit: 'c1', check: 'test', red: true, seen: 'held-out' },
    { commit: 'c1', check: 'lint', red: false, seen: 'base' },
  ])
  const r = foldBoard([runStarted()])
  expect(refusal(r, checked({ run: 'nope' }))).toContain('no run nope')
  expect(refusal(r, checked({ commit: '' }))).toContain('commit')
  expect(refusal(r, checked({ red: 'yes' }))).toContain('red')
  expect(refusal(r, checked({ seen: 'guess' }))).toContain('seen by')
})

test('the held-out result of a pass is kept for each step, and a later pass replaces only the steps it names', () => {
  const held = (step: string, result: 'green' | 'red' | 'left' | 'not-run', note = '') => ({
    step,
    text: `Given ${step}\nThen it works`,
    result,
    note,
  })
  const first = ev('board:held-out', { id: 'w/01', pass: 1, lines: [held('s1', 'red', 'saw x'), held('s2', 'green')] })
  const s = foldBoard([...building, first, ev('board:held-out', { id: 'w/01', pass: 2, lines: [held('s1', 'left', 'red twice')] })])
  expect(s.setAside).toEqual([])
  expect(s.tickets.get('w/01')?.held).toEqual([held('s1', 'left', 'red twice'), held('s2', 'green')])

  const bad = foldBoard([
    ...building,
    ev('board:held-out', { id: 'w/01', pass: 0, lines: [] }),
    ev('board:held-out', { id: 'w/01', pass: 1, lines: [held('s1', 'odd' as never)] }),
    ev('board:held-out', { id: 'w/01', pass: 1, lines: 'none' }),
    ev('board:held-out', { id: 'w/02', pass: 1, lines: [] }),
  ])
  expect(bad.setAside.length).toBe(4)
  expect(bad.tickets.get('w/01')?.held).toBeUndefined()
})

test('a run starts with a budget that a resume keeps, and the passes of its builds add up to the run cost', () => {
  const budgeted = ev('board:run-started', { run: 'w-r1', subtree: 'w', pid: 100, commit: 'abc', budget: 50 })
  const pass = (n: number, cost: number) => ev('board:pass-ended', { id: 'w/01', pass: n, result: 'red', class: 'code', cost })
  const s = foldBoard([
    planned('w/01'),
    budgeted,
    moved('w/01', 'building', 'trigger'),
    ev('board:build-started', { id: 'w/01', run: 'w-r1' }),
    pass(1, 2),
    pass(2, 3.5),
    runStarted('w-r1', 200),
  ])
  expect(s.runs.get('w-r1')).toMatchObject({ budget: 50, cost: 5.5, pid: 200 })
  expect(foldBoard([runStarted()]).runs.get('w-r1')?.budget).toBeUndefined()
  const bad = foldBoard([ev('board:run-started', { run: 'r', subtree: 'w', pid: 1, commit: 'c', budget: 0 })])
  expect(bad.setAside[0]?.why).toContain('dollars above zero')
})

test('the first over-budget flag stays on the ticket, a second is refused, and a spent budget needs a run with a budget', () => {
  const flag = ev('board:over-budget', { id: 'w/01', total: 25, line: 20 })
  const s = foldBoard([...building, ev('board:build-started', { id: 'w/01', run: 'w-r1' }), flag])
  expect(s.tickets.get('w/01')?.overBudget).toEqual({ total: 25, line: 20 })
  expect(refusal(s, flag)).toContain('flagged over budget already')
  expect(refusal(s, ev('board:over-budget', { id: 'w/01', total: 0, line: 20 }))).toContain('dollars')
  expect(refusal(s, ev('board:budget-spent', { run: 'w-r1', spent: 9 }))).toContain('has no budget')
  const budgeted = foldBoard([ev('board:run-started', { run: 'w-r1', subtree: 'w', pid: 1, commit: 'c', budget: 5 })])
  expect(refusal(budgeted, ev('board:budget-spent', { run: 'w-r1', spent: 'x' }))).toContain('in dollars')
  const spent = foldBoard([
    ev('board:run-started', { run: 'w-r1', subtree: 'w', pid: 1, commit: 'c', budget: 5 }),
    ev('board:budget-spent', { run: 'w-r1', spent: 6 }),
  ])
  expect(spent.runs.get('w-r1')?.budgetSpent).toBe(6)
})

test('an offline pass is free and stays outside the ceiling of free passes', () => {
  const ticket = foldBoard([
    ...building,
    ev('board:build-started', { id: 'w/01', run: 'w-r1' }),
    redPass(1, 'A', { class: 'offline' }),
    redPass(2, 'B', { class: 'offline' }),
    redPass(3, 'C', { class: 'infra' }),
  ]).tickets.get('w/01')
  expect(ticket).toMatchObject({ passes: 3, spent: 0, free: 1 })
})

test('a build that died keeps its identity: the death is recorded on the ticket, and the next pass of the build clears it', () => {
  const died = [
    ...building,
    ev('board:build-started', { id: 'w/01', run: 'w-r1', branch: 'b', cap: 4 }),
    ev('board:pass-ended', { id: 'w/01', pass: 1, result: 'red', class: 'died', cost: 0, wallMs: 0 }),
    ev('board:build-died', { id: 'w/01', pass: 1, failure: 'the process died', obligation: 'build-w-01-1' }),
  ]
  const s = foldBoard(died)
  expect(s.setAside).toEqual([])
  // A death is a free pass: it does not count against the cap.
  expect(s.tickets.get('w/01')).toMatchObject({
    builds: 1,
    cap: 4,
    spent: 0,
    free: 1,
    died: { pass: 1, failure: 'the process died', obligation: 'build-w-01-1' },
  })
  const next = foldBoard([...died, ev('board:pass-ended', { id: 'w/01', pass: 2, result: 'red', class: 'code' })])
  expect(next.tickets.get('w/01')?.died).toBeUndefined()
  expect(next.tickets.get('w/01')).toMatchObject({ builds: 1, spent: 1, free: 1 })
  const again = foldBoard([...died, ev('board:build-started', { id: 'w/01', run: 'w-r1' })])
  expect(again.tickets.get('w/01')?.died).toBeUndefined()
})

test('a death names the pass and its failure, and only a building ticket has one', () => {
  const s = foldBoard(building)
  expect(refusal(s, ev('board:build-died', { id: 'w/01', failure: 'f' }))).toContain('pass')
  expect(refusal(s, ev('board:build-died', { id: 'w/01', pass: 1, failure: ' ' }))).toContain('failure')
  expect(refusal(foldBoard([planned('w/01')]), ev('board:build-died', { id: 'w/01', pass: 1, failure: 'f' }))).toContain('only a building ticket')
})

test('a run shows that it waits for a healthy machine until the wait ends', () => {
  const waiting = foldBoard([runStarted(), ev('board:run-waiting', { run: 'w-r1', waiting: true })])
  expect(waiting.runs.get('w-r1')?.waiting).toBe(true)
  const done = foldBoard([
    runStarted(),
    ev('board:run-waiting', { run: 'w-r1', waiting: true }),
    ev('board:run-waiting', { run: 'w-r1', waiting: false }),
  ])
  expect(done.runs.get('w-r1')?.waiting).toBeUndefined()
  expect(refusal(foldBoard([runStarted()]), ev('board:run-waiting', { run: 'w-r1', waiting: 'yes' }))).toContain('healthy machine')
  expect(refusal(foldBoard([runStarted()]), ev('board:run-waiting', { run: 'nope', waiting: true }))).toContain('no run nope')
})
