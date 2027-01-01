import { describe, expect, test } from 'bun:test'
import { foldBoard, type Ticket } from './board.ts'
import {
  classify,
  factsOf,
  foldRunView,
  foldSessions,
  followUpKind,
  passesOf,
  passHistory,
  passRows,
  runsOf,
  STEP_IDS,
  stageState,
  standingOf,
  stepDetail,
  sumFacts,
} from './run-view.ts'
import type { EvidenceState } from './heldout-evidence.ts'
import { at, busy, evidence, input, logs, NOW, step } from './testing/run-fixture.ts'

describe('classify', () => {
  test.each([
    ['spec-writer', 'plan.spec', 'Spec writer'],
    ['overseer-3', 'build.overseer', 'Overseer'],
    ['judge-final-01-causes-again', 'judge.causes', 'Cause grouper'],
    ['heldout-sort-1', 'judge.causes', 'Red-step sorter'],
    ['judge-final-01', 'judge.judge', 'Judge'],
    ['judge-01', 'build.tickets', 'Judge'],
    ['heldout-binder-final-2-rebind', 'val.rebind', 'Test writer (rebind)'],
    ['heldout-binder-01', 'build.tickets', 'Test writer'],
    ['something-new', 'build.tickets', 'something-new'],
  ])('%s is the step %s', (name, stepId, role) => {
    expect(classify(name)).toEqual({ step: stepId as never, role })
  })

  test('the transcript name says which step a step author worked for', () => {
    expect(classify('heldout-author-1', 'a/heldout-author-1-rewrite-2.jsonl')?.step).toBe('val.freshen')
    expect(classify('heldout-author-1', 'a/heldout-author-1-judged-2.jsonl')?.step).toBe('judge.judge')
    expect(classify('heldout-author-1', 'a/heldout-author-1-diagnose-2.jsonl')?.step).toBe('loop.diagnose')
    expect(classify('heldout-author-1', 'a/heldout-author-1-check-2.jsonl')?.role).toBe('Step author (check)')
    expect(classify('heldout-author-1')?.role).toBe('Step author')
  })

  test('a chat turn and a diagram run are not part of a run', () => {
    expect(classify('turn-1')).toBeNull()
    expect(classify('diagram-scout')).toBeNull()
  })
})

describe('foldSessions', () => {
  test('a session with no end runs while its process is alive, else it is lost', () => {
    const l = busy()
    const live = foldSessions(input(l)).filter((s) => !s.endedAt)
    expect(live.map((s) => s.state)).toEqual(['run', 'run', 'run'])
    expect(live[0]!.ms).toBe(Date.parse(NOW) - Date.parse(at(42)))
    const dead = foldSessions(input(l, { alive: () => false })).filter((s) => !s.endedAt)
    expect(dead.map((s) => s.state)).toEqual(['lost', 'lost', 'lost'])
  })

  test('an end with no start still counts, and its start comes from its time', () => {
    const l = logs()
    l.session('pass-1', undefined, 10, { ticket: 'v0/01', pass: 2, result: 'stopped' })
    l.session('turn-1', undefined, 10)
    l.session('turn-2', 1, 2)
    l.session('pass-1', 1, 2, { ticket: 'other/01' })
    const all = foldSessions(input(l))
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ state: 'stopped', startedAt: at(9), ticket: 'v0/01', pass: 2 })
  })

  test('the model comes from the transcript, and a failed end keeps its error', () => {
    const l = logs()
    l.session('pass-1', 1, 2, { ticket: 'v0/01', file: 't.jsonl', result: 'silent', error: 'no output' })
    const [s] = foldSessions(input(l, { models: new Map([['t.jsonl', 'opus']]) }))
    expect(s).toMatchObject({ model: 'opus', state: 'error', error: 'no output', result: 'silent', turns: 3, costUsd: 1 })
  })
})

describe('facts', () => {
  test('no session gives no time and no cost, not zero', () => {
    expect(factsOf([])).toEqual({ sessions: 0, models: [] })
  })

  test('a running session leaves the end open, for a step and for a stage', () => {
    const l = busy()
    const all = foldSessions(input(l))
    expect(factsOf(all).end).toBeUndefined()
    const done = factsOf(all.filter((s) => s.step === 'plan.spec'))
    expect(done).toMatchObject({ start: at(0), end: at(2), ms: 120_000, cost: 1, sessions: 1 })
    expect(sumFacts([done, factsOf(all)]).end).toBeUndefined()
    expect(sumFacts([done, done])).toMatchObject({ sessions: 2, cost: 2, ms: 240_000, end: at(2) })
  })
})

describe('tickets', () => {
  const t = (more: Partial<Ticket>) => ({ column: 'ready', openBlockers: [], archived: false, ...more }) as unknown as Ticket

  test('a parked ticket needs a person; a waiting one does not', () => {
    expect(standingOf(t({ column: 'blocked' }))).toBe('parked')
    expect(standingOf(t({ column: 'blocked', openBlockers: ['a'], heldBy: 'stuck' }))).toBe('parked')
    expect(standingOf(t({ column: 'blocked', openBlockers: ['a'] }))).toBe('waits')
    expect(standingOf(t({ column: 'done' }))).toBe('merged')
    expect(standingOf(t({ archived: true }))).toBe('archived')
    expect(standingOf(t({}))).toBe('ready')
  })

  test('each follow-up belongs to the loop step that filed it', () => {
    expect(followUpKind(t({ monitor: 'flaky:x' }))).toBe('flaky')
    expect(followUpKind(t({ monitor: 'red-main:x' }))).toBe('redmain')
    expect(followUpKind(t({ redMain: true }))).toBe('redmain')
    expect(followUpKind(t({ monitor: 'hang:x' }))).toBe('slow')
    expect(followUpKind(t({ rework: true }))).toBe('person')
    expect(followUpKind(t({ followUpOf: 'a', steps: ['1'] }))).toBe('final')
    expect(followUpKind(t({ followUpOf: 'a' }))).toBe('gap')
    expect(followUpKind(t({}))).toBeUndefined()
  })
})

describe('states', () => {
  test('a stage shows what needs a look first', () => {
    expect(stageState(['done', 'fail', 'you', 'run'])).toBe('run')
    expect(stageState(['done', 'fail', 'you'])).toBe('you')
    expect(stageState(['done', 'fail'])).toBe('fail')
    expect(stageState(['done', 'done', 'none'])).toBe('done')
    expect(stageState(['done', 'idle'])).toBe('wait')
    expect(stageState(['idle'])).toBe('idle')
    expect(stageState(['none', 'new'])).toBe('new')
    expect(stageState(['none'])).toBe('none')
  })
})

describe('the passes of the held-out steps', () => {
  const pass = (label: string, n: number, steps: ReturnType<typeof step>[], ended = true) => ({
    label,
    startedAt: at(n),
    ...(ended ? { endedAt: at(n + 1) } : {}),
    steps,
  })
  const first = pass('final-3', 60, [step('01.1', 'fail'), step('01.2', 'fail')])
  const again = pass('final-3-judged', 63, [step('01.2', 'pass')])

  test("the judge's second run of a step is a part of its pass, and takes the place of the first result", () => {
    const [one, ...more] = passesOf([first, again])
    expect(more).toEqual([])
    expect(one).toMatchObject({ label: 'final-3', startedAt: at(60), endedAt: at(64) })
    expect(one!.steps.map((s) => [s.id, s.state, s.label])).toEqual([
      ['01.1', 'fail', undefined],
      ['01.2', 'pass', 'final-3-judged'],
    ])
    expect(passesOf([first, { ...again, endedAt: undefined }])[0]!.endedAt).toBeUndefined()
    expect(passesOf([again])).toEqual([again])
  })

  test('a test written again is a part of its pass too (#val-heldout-judge-wrong-test)', () => {
    const [one, ...more] = passesOf([first, again, pass('final-3-repair', 65, [step('01.1', 'pass')])])
    expect(more).toEqual([])
    expect(one!.steps.map((s) => [s.state, s.label])).toEqual([
      ['pass', 'final-3-repair'],
      ['pass', 'final-3-judged'],
    ])
  })

  test('a pass that ran nothing is not one, but a pass that just started is', () => {
    const none = pass('final-4', 66, [step('01.1', 'not-run'), step('01.2', 'not-run')])
    const starting = pass('final-5', 68, [step('01.1', 'waiting'), step('01.2', 'waiting')], false)
    expect(passesOf([first, none]).map((p) => p.label)).toEqual(['final-3'])
    expect(passesOf([first, starting]).map((p) => p.label)).toEqual(['final-3', 'final-5'])
    expect(passesOf([first, starting, { ...first, label: 'final-6' }]).map((p) => p.label)).toEqual(['final-3', 'final-6'])
  })

  const reworded = (id: string, state: EvidenceState) => ({ ...step(id, state), text: 'another text' })
  const passes = [
    pass('final-1', 10, [step('a', 'fail'), step('b', 'pass'), step('c', 'fail'), step('d', 'fail'), step('e', 'pass')]),
    pass('final-2', 20, [step('a', 'fail'), step('b', 'fail'), reworded('c', 'pass'), step('d', 'not-run'), step('e', 'pass')]),
    pass('final-3', 30, [step('a', 'pass'), step('b', 'fail'), reworded('c', 'pass'), step('d', 'pass'), step('e', 'waiting')], false),
  ]

  test('each step says how it changed against its last result, and when its text was rewritten', () => {
    const history = passHistory(passes)
    const words = (id: string) => history[id]!.map((s) => `${s?.change ?? '-'}${s?.rewritten ? ' text' : ''}`)
    expect(words('a')).toEqual(['-', 'still-red', 'fixed'])
    expect(words('b')).toEqual(['-', 'new-red', 'still-red'])
    expect(words('c')).toEqual(['-', 'fixed text', '-'])
    // A pass that did not run the step does not hide that it was red before.
    expect(words('d')).toEqual(['-', 'not-run', 'fixed'])
    expect(words('e')).toEqual(['-', '-', '-'])
  })

  test('a step that a pass does not hold has no entry, and a red new step is new red', () => {
    const history = passHistory([pass('final-1', 10, [step('a', 'pass')]), pass('final-2', 20, [step('a', 'pass'), step('z', 'fail')])])
    expect(history.z).toEqual([null, { state: 'fail', change: 'new-red' }])
  })

  test('each pass counts its results and its changes; only the newest can still run', () => {
    const rows = passRows(passes, true)
    expect(rows.map((r) => r.state)).toEqual(['fail', 'fail', 'run'])
    expect(rows[0]!.since).toBeUndefined()
    expect(rows[1]!.since).toEqual({ fixed: 1, fixedByText: 1, newRed: 1, stillRed: 1, rewritten: 1 })
    expect(rows[2]).toMatchObject({ n: 3, total: 5, counts: { pass: 3, fail: 1, waiting: 1 } })
    expect(passRows(passes, false)[2]!.state).toBe('fail')
    expect(passRows([{ ...passes[2]!, endedAt: undefined }, passes[0]!], true)[0]!.state).toBe('fail')
    expect(passRows([pass('final-1', 10, [])], false)[0]!.state).toBe('done')
  })
})

describe('foldRunView', () => {
  test('every step of the pipeline has a place, also in a run with no record', () => {
    const map = foldRunView(input(logs()))
    expect(Object.keys(map.steps).sort()).toEqual([...STEP_IDS].sort())
    expect(map.cost).toBe(0)
    expect(map.now).toEqual([])
    expect(map.waits).toEqual([])
    expect(map.steps['plan.spec']).toMatchObject({ state: 'none', short: 'no record', result: '' })
    expect(map.steps['val.run']).toMatchObject({ state: 'idle', short: 'not started' })
    expect(map.steps['end.g3'].state).toBe('new')
  })

  test('the map costs and counts are the sums of the sessions', () => {
    const l = busy()
    const all = foldSessions(input(l))
    const map = foldRunView(input(l, { evidence }))
    expect(map.sessions).toBe(all.length)
    expect(map.cost).toBe(all.reduce((a, s) => a + (s.costUsd ?? 0), 0))
    expect(map.stages.reduce((a, s) => a + s.facts.sessions, 0)).toBe(all.length)
    expect(map.stages.reduce((a, s) => a + (s.facts.cost ?? 0), 0)).toBeCloseTo(map.cost)
  })

  test('a live run says what runs and what waits for you', () => {
    const map = foldRunView(input(busy(), { evidence }))
    expect(map.live).toBe(true)
    expect(map.steps['build.tickets'].result).toContain('parked')
    expect(map.steps['build.full'].state).toBe('run')
    expect(map.steps['build.merge']).toMatchObject({ state: 'done', short: '2 tries' })
    expect(map.steps['val.run']).toMatchObject({ state: 'run', short: '1/3' })
    expect(map.steps['end.g2'].state).toBe('you')
    expect(map.steps['end.digest'].state).toBe('idle')
    expect(map.now.map((x) => x.step)).toContain('val.run')
    expect(map.now.map((x) => x.title)).toContain('Full test run')
    expect(map.waits.map((x) => x.title)).toEqual(
      expect.arrayContaining(['G2 waits for you', 'v0/03 is parked', '1 question for you', '1 note of the run monitor']),
    )
  })

  test('an ended run has a written digest and a passed gate asks for nothing', () => {
    const l = busy()
    l.b(70, 'gate.passed', { run: 'v0', gate: 'G2', tip: 'b' })
    const map = foldRunView(input(l, { evidence: [evidence[0]!], alive: () => false }))
    expect(map.live).toBe(false)
    expect(map.steps['end.digest'].state).toBe('done')
    expect(map.steps['end.g2'].state).toBe('done')
    expect(map.waits.map((x) => x.step)).not.toContain('build.monitor')
    expect(map.steps['loop.person'].short).toBe('2')
    expect(map.steps['loop.diagnose']).toMatchObject({ state: 'wait', short: '1 parked' })
  })
})

describe('stepDetail', () => {
  test('a ticket costs the sum of its sessions, the same sum as the map', () => {
    const l = busy()
    const rows = stepDetail(input(l), 'plan.checks').tickets!
    expect(rows.map((t) => t.id)).toEqual(['v0/01', 'v0/02', 'v0/03', 'v0/04'])
    const spent = foldSessions(input(l))
      .filter((s) => s.ticket === 'v0/01')
      .reduce((a, s) => a + (s.costUsd ?? 0), 0)
    expect(rows[0]!.costUsd).toBe(spent)
    expect(rows[0]!.filedAt).toBe(at(10))
  })

  test('each step returns its own records', () => {
    const l = busy()
    const i = input(l, { evidence, planCards: [{ id: 'c1', title: 'A choice' }] })
    const d = (id: (typeof STEP_IDS)[number]) => stepDetail(i, id)
    expect(d('plan.bodies').sessions).toHaveLength(2)
    expect(d('plan.cards').cards).toHaveLength(1)
    expect(d('build.merge').merges!.map((m) => [m.ticket, m.green, m.ms])).toEqual([
      ['v0/02', false, undefined],
      ['v0/01', true, 42_000],
    ])
    expect(d('build.full').fulls![0]!.running).toBe(true)
    expect(d('build.monitor').notes!.map((n) => n.type)).toEqual(['closed', 'ticket', 'note'])
    expect(d('val.run').passes!.map((r) => r.n)).toEqual([1, 2])
    expect(d('judge.judge').judged).toHaveLength(1)
    expect(d('judge.causes').groups).toHaveLength(1)
    expect(d('end.collect').decisions).toHaveLength(2)
    expect(d('end.digest')).toMatchObject({ digest: 'The digest', counts: { red: 1, parked: 2, notes: 1, open: 1 } })
    expect(d('end.g2').gate).toMatchObject({ reason: 'approve the build' })
    expect(d('loop.final').tickets!.map((t) => t.id)).toEqual(['v0/05'])
    expect(d('loop.flaky').tickets!.map((t) => t.id)).toEqual(['v0/06'])
    expect(d('loop.redmain').tickets!.map((t) => t.id)).toEqual(['v0/07'])
    expect(d('loop.slow').tickets!.map((t) => t.id)).toEqual(['v0/08'])
    expect(d('loop.gap').tickets!.map((t) => t.id)).toEqual(['v0/10'])
    expect(d('loop.person').followups![0]!.why).toBe('wrong colour')
    expect(d('loop.diagnose').tickets!.map((t) => t.id)).toEqual(['v0/05'])
  })

  test('with no record a gate and a digest are empty', () => {
    expect(stepDetail(input(logs()), 'end.g2')).toMatchObject({ gate: {}, counts: { red: 0 } })
    expect(stepDetail(input(logs()), 'plan.checks').tickets).toEqual([])
  })

  test('the runs of the board are its plans and its ticket runs', () => {
    expect(runsOf(foldBoard(busy().board))).toEqual(['v0'])
  })
})
