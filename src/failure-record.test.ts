import { describe, expect, test } from 'bun:test'
import {
  classify,
  envSignature,
  fingerprintOf,
  gradeOf,
  greenSteps,
  isCharged,
  moneyLines,
  nextRung,
  recurringTests,
  redSteps,
  redTestsIn,
  redChecksOf,
  checkFailure,
  stepRows,
  withoutLines,
} from './failure-record.ts'
import type { Failure } from './build-prompt.ts'

const check = (tail = ''): Failure => ({ kind: 'check', cmd: 'make test', code: 1, tail })

describe('the failure record (#build-failure-record)', () => {
  test('the red tests come from the runner marks of bun, jest, playwright, go and pytest', () => {
    const out = [
      '(fail) list > adds an item [12.3ms]',
      '\x1b[31m✕ removes an item (5 ms)\x1b[0m',
      '✘  3 [chromium] › e2e/a.spec.ts:4:1 › opens the map (1.2s)',
      '--- FAIL: TestParse (0.00s)',
      'FAILED tests/test_a.py::test_b - assert 1 == 2',
      '(pass) list > shows it',
      '(fail) list > adds an item [9ms]',
    ].join('\n')
    expect(redTestsIn(out)).toEqual([
      'TestParse',
      '[chromium] › e2e/a.spec.ts:4:1 › opens the map',
      'list > adds an item',
      'removes an item',
      'tests/test_a.py::test_b',
    ])
    expect(redTestsIn('all good')).toEqual([])
  })

  test('an exhausted machine is named from its error text', () => {
    expect(envSignature('spawn bun EAGAIN')).toContain('EAGAIN')
    expect(envSignature('Error: listen EADDRINUSE :::4000')).toContain('port')
    expect(envSignature('ENOSPC: no space left on device')).toContain('disk')
    expect(envSignature('expected 1 to be 2')).toBeUndefined()
    expect(envSignature(undefined)).toBeUndefined()
  })

  test('a check: infra, then env, then inherited from the base, then recurring, then code', () => {
    expect(classify({ failure: check(), checkInfra: 'command not found' })).toMatchObject({ class: 'infra', charged: false })
    expect(classify({ failure: check(), output: 'fork: EAGAIN' })).toMatchObject({ class: 'env', charged: false })
    expect(classify({ failure: check(), redTests: ['a'], baseRedTests: ['a', 'b'] })).toMatchObject({
      class: 'inherited',
      charged: false,
      masked: ['a'],
    })
    expect(classify({ failure: check(), redTests: ['a'], recurring: ['a'] })).toMatchObject({ class: 'env', charged: false })
    expect(classify({ failure: check(), redTests: ['a', 'c'], baseRedTests: ['a'], recurring: ['a'] })).toMatchObject({
      class: 'code',
      charged: true,
      redTests: ['a', 'c'],
    })
    expect(classify({ failure: check() }).why).toBe('the check is red: make test (exit 1)')
  })

  test('the other failures, and the builder cause kept as a hint', () => {
    const named = { cause: 'spec-gap' as const, why: 'no card says' }
    expect(classify({ failure: { kind: 'silence', detail: 'no event' } }).class).toBe('infra')
    expect(classify({ failure: { kind: 'died', detail: 'gone' } }).class).toBe('infra')
    expect(classify({ failure: { kind: 'looping', reason: 'again' } })).toMatchObject({ class: 'looping', charged: true })
    // #build-overseer-loop: a builder session that ended at the wall-clock cap counts against the cap.
    expect(classify({ failure: { kind: 'timeout', detail: 'killed after 2400ms wall-clock cap' } })).toMatchObject({
      class: 'looping',
      charged: true,
    })
    expect(classify({ failure: { kind: 'merge', cmd: 'git merge main', code: 1, tail: '', conflict: true } })).toMatchObject({
      class: 'conflict',
      charged: false,
    })
    expect(classify({ failure: { kind: 'merge', cmd: 'make test', code: 2, tail: '' } }).class).toBe('code')
    expect(classify({ failure: { kind: 'step', step: 'grader', detail: 'no JSON' } }).class).toBe('judge-defect')
    expect(classify({ failure: { kind: 'step', step: 'held-out', detail: 'x' } }).class).toBe('infra')
    expect(classify({ failure: { kind: 'grade', lines: [{ card: 'kid', score: 2, gap: 'x', person: true }] } }).class).toBe('person-gap')
    // #build-failure-record-person-gap: one line the builder can fix makes the grade a judge failure.
    const mixed = [
      { card: 'kid', score: 2, gap: 'x', person: true as const },
      { card: 'kid2', score: 2, gap: 'y' },
    ]
    expect(classify({ failure: { kind: 'grade', lines: mixed } })).toMatchObject({ class: 'judge', charged: true })
    expect(classify({ failure: { kind: 'grade', lines: [{ card: 'kid', score: 2, gap: 'x' }] }, named })).toMatchObject({
      class: 'judge',
      charged: true,
      hint: named,
    })
    expect(classify({ failure: { kind: 'review', findings: [{ area: 'security', severity: 'HIGH', impact: 'x' }] } }).class).toBe('judge')
    expect(isCharged('env')).toBe(false)
  })

  test('a pass the connection cut off is offline and free, ahead of infra and env (#build-offline)', () => {
    const cut = { kind: 'offline' as const, detail: 'getaddrinfo ENOTFOUND api.anthropic.com' }
    expect(classify({ failure: cut })).toMatchObject({ class: 'offline', charged: false })
    // The failure of a check beside it does not change the class: the facts say offline first.
    expect(classify({ failure: { ...cut, also: [check()] }, checkInfra: 'timeout', output: 'fork: EAGAIN' }).class).toBe('offline')
    expect(isCharged('offline')).toBe(false)
  })

  test('two passes on the same tree with the same red ids share a fingerprint', () => {
    const a = fingerprintOf('t1', check(), ['x', 'y'])
    expect(fingerprintOf('t1', check('other text'), ['y', 'x'])).toBe(a)
    expect(fingerprintOf('t2', check(), ['x', 'y'])).not.toBe(a)
    expect(fingerprintOf('t1', check(), ['x'])).not.toBe(a)
    const both: Failure = {
      ...check(),
      also: [
        { kind: 'grade', lines: [{ card: 'kid', score: 1, gap: '' }] },
        { kind: 'looping', reason: '' },
      ],
    }
    expect(fingerprintOf('t1', both)).not.toBe(fingerprintOf('t1', check()))
    expect(fingerprintOf(undefined, { kind: 'step', step: 'grader', detail: '' })).toMatch(/^[0-9a-f]{12}$/)
    expect(fingerprintOf('t', { kind: 'review', findings: [{ area: 'a', severity: 'HIGH', impact: '' }] })).toMatch(/^[0-9a-f]{12}$/)
    expect(fingerprintOf('t', { kind: 'merge', cmd: 'm', code: 1, tail: '' })).toMatch(/^[0-9a-f]{12}$/)
  })
})

describe('a held-out step red only after the main line merged in (#build-heldout-main-clash)', () => {
  const steps = (ids: string[]): Failure => ({
    kind: 'check',
    cmd: `held-out step ${ids.join(', ')}`,
    code: 1,
    tail: 'What the test saw: …',
  })

  test('steps that all passed on the last candidate make the pass a free clash with the main line', () => {
    const r = classify({ failure: steps(['42.4', '42.5']), stepClash: { red: ['42.4', '42.5'], greenBefore: ['42.1', '42.4', '42.5'] } })
    expect(r).toMatchObject({ class: 'conflict', charged: false })
    expect(r.why).toContain('42.4, 42.5')
    expect(r.why).toContain("after the main line's tip merged in")
  })

  test('a step that never passed before keeps the pass charged', () => {
    expect(classify({ failure: steps(['42.4', '42.6']), stepClash: { red: ['42.4', '42.6'], greenBefore: ['42.4'] } })).toMatchObject({
      class: 'code',
      charged: true,
    })
  })

  test('a pass that also failed another gate for its own reason keeps the pass charged', () => {
    const grade: Failure = { kind: 'grade', lines: [{ card: 'kid', score: 2, gap: 'missing' }] } as Failure
    const both = { ...steps(['42.4']), also: [grade] } as Failure
    expect(classify({ failure: both, stepClash: { red: ['42.4'], greenBefore: ['42.4'] } })).toMatchObject({ class: 'code', charged: true })
  })

  test('without the fact, which the build gives only when the main line merged in, red steps are the code', () => {
    expect(classify({ failure: steps(['42.4']) })).toMatchObject({ class: 'code', charged: true })
  })

  test('the failing steps are the red ones still in the gate, and a step green on its rerun passed', () => {
    const rows = stepRows({
      ownSteps: [
        { id: '1', result: 'fail' },
        { id: '2', result: 'fail', out: 'repeated' },
        { id: '3', result: 'pass', flaky: true },
        { id: '4', result: 'pass' },
        { id: '5', result: 'not-run' },
      ],
    })
    expect(redSteps(rows)).toEqual(['1'])
    expect(redSteps([{ id: '6', result: 'fail', out: 'followup' }])).toEqual([])
    expect(greenSteps(rows)).toEqual(['3', '4'])
    expect(stepRows({})).toEqual([])
  })
})

describe('the router (#build-router)', () => {
  test('the ladder: a fresh pass, the arbiter when disputed, then stop, each once', () => {
    expect(nextRung([], false)).toBe('fresh')
    expect(nextRung(['fresh'], false)).toBe('stop')
    expect(nextRung(['fresh'], true)).toBe('arbiter')
    expect(nextRung(['fresh', 'arbiter'], true)).toBe('stop')
  })

  test('the tests red in other tickets within the window recur', () => {
    const lines = [
      { at: '2026-10-31T10:00:00Z', ticket: 'v0/1', tests: ['a'] },
      { at: '2026-10-31T11:30:00Z', ticket: 'v0/2', tests: ['b'] },
      { at: '2026-10-31T11:40:00Z', ticket: 'v0/3', tests: ['c'] },
    ]
    expect([...recurringTests(lines, 'v0/3', Date.parse('2026-10-31T11:00:00Z'))]).toEqual(['b'])
  })

  test('the money lines are three and ten times the median green ticket, from five tickets on (#build-budget-money, #build-budget-money-hard)', () => {
    expect(moneyLines([1, 2, 3])).toEqual({ over: 20, stop: 66.67 })
    expect(moneyLines([1, 2, 3, 4, 50])).toEqual({ over: 9, stop: 30 })
    expect(moneyLines([1, 2, 3, 4, 5, 6])).toEqual({ over: 10.5, stop: 35 })
  })
})

describe('a waived grade line (#build-dispute)', () => {
  const grade = (cards: string[]): Failure => ({ kind: 'grade', lines: cards.map((card) => ({ card, score: 2, gap: '' })) })

  test('the grade part of a failure, first or beside another', () => {
    expect(gradeOf(undefined)).toBeUndefined()
    expect(gradeOf(grade(['a']))!.lines).toHaveLength(1)
    expect(gradeOf({ ...check(), also: [grade(['b'])] })!.lines[0].card).toBe('b')
    expect(gradeOf(check())).toBeUndefined()
  })

  test('taking lines out: a grade with none left goes, the next failure moves up, none left is green', () => {
    expect(withoutLines(grade(['a']), ['a'])).toBeUndefined()
    expect(withoutLines(grade(['a', 'b']), ['a'])).toEqual(grade(['b']))
    expect(withoutLines({ ...grade(['a']), also: [check()] } as Failure, ['a'])).toEqual(check())
    expect(withoutLines({ ...check(), also: [grade(['a']), { kind: 'looping', reason: 'x' }] } as Failure, ['a'])).toEqual({
      ...check(),
      also: [{ kind: 'looping', reason: 'x' }],
    })
  })
})

describe('the red checks of a run, as the next builder reads them (#build-stateless)', () => {
  const run = [
    { cmd: 'make lint', ok: true, code: 0, ms: 1, tail: '' },
    {
      cmd: 'make test',
      ok: false,
      code: -1,
      ms: 300000,
      tail: '(pass) c\n\n[killed after 300000ms]',
      // The red test is far before the end of the output.
      output: `(fail) an early one [15000.00ms]\n${'(pass) c\n'.repeat(2000)}[killed after 300000ms]`,
      infra: 'killed after 300000ms',
      limit: true as const,
      file: '.werk/runs/B1/check-1-2.txt',
    },
    { cmd: 'make e2e', ok: false, code: 127, ms: 1, tail: 'no such command', infra: 'command not found' },
  ]

  test('every red one, with the tests of its whole output; only a kill by werk is a kill', () => {
    expect(redChecksOf(run)).toEqual([
      {
        cmd: 'make test',
        code: -1,
        tail: run[1]!.tail,
        killed: 'killed after 300000ms',
        tests: ['an early one'],
        file: '.werk/runs/B1/check-1-2.txt',
      },
      { cmd: 'make e2e', code: 127, tail: 'no such command', tests: [] },
    ])
  })

  test('the failure of the run is named by its first red check, and holds them all', () => {
    expect(checkFailure(run)).toMatchObject({ kind: 'check', cmd: 'make test', code: -1, checks: redChecksOf(run) })
  })
})
