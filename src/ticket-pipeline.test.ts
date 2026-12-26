import { describe, expect, test } from 'bun:test'
import type { PipelineEvent } from './pipeline.ts'
import { checkLabel, foldTicketPipeline } from './ticket-pipeline.ts'

const BUILD = 'b1'
const T0 = Date.parse('2026-10-29T10:00:00Z')
let seq = 0
const ev = (type: 'step.started' | 'step.ended', sec: number, payload: Record<string, unknown>): PipelineEvent =>
  ({
    seq: ++seq,
    at: new Date(T0 + sec * 1000).toISOString(),
    actor: 'agent',
    type,
    payload: { build: BUILD, ticket: 'x/01', ...payload },
  }) as unknown as PipelineEvent

const start = (sec: number, step: string, extra: Record<string, unknown> = {}) => ev('step.started', sec, { step, ...extra })
const end = (sec: number, step: string, extra: Record<string, unknown>) => ev('step.ended', sec, { step, ...extra })

/** A pass in the stages layout: static checks together, then tests, grader and reviewers together. */
function stagesPass(pass: number, o: { lintRed?: boolean; passEnd?: Record<string, unknown>; at?: number } = {}): PipelineEvent[] {
  const a = o.at ?? 0
  const out = [
    start(a, 'pass', { pass }),
    start(a, 'session', { pass, name: `pass-${pass}` }),
    end(a + 10, 'session', { pass, name: `pass-${pass}`, ms: 10000, result: 'ok', costUsd: 1, turns: 4 }),
    start(a + 11, 'check', { pass, name: 'make lint' }),
    end(a + 12, 'check', {
      pass,
      name: 'make lint',
      ms: 1000,
      result: o.lintRed ? 'red' : 'ok',
      code: o.lintRed ? 1 : 0,
      file: `.werk/runs/${BUILD}/check-${pass}-1.txt`,
    }),
  ]
  if (!o.lintRed) {
    out.push(
      start(a + 13, 'check', { pass, name: 'make test' }),
      start(a + 13, 'session', { pass, name: `grade-${pass}` }),
      end(a + 20, 'check', { pass, name: 'make test', ms: 7000, result: 'ok', code: 0, file: `.werk/runs/${BUILD}/check-${pass}-2.txt` }),
      end(a + 25, 'session', { pass, name: `grade-${pass}`, ms: 12000, result: 'ok' }),
    )
  }
  if (o.passEnd) out.push(end(a + 30, 'pass', { pass, ms: 30000, result: o.passEnd.green ? 'green' : 'red', pass_end: o.passEnd }))
  return out
}

describe('attempts, passes and boxes from the log', () => {
  test('a red lint leaves every later step dashed, with the gate and exit code on the red box', () => {
    const events = [
      start(0, 'build', { cap: 5 }),
      ...stagesPass(1, {
        lintRed: true,
        passEnd: { green: false, failure: 'check', gate: { gate: 'check', name: 'make lint' }, checks: [] },
      }),
      end(31, 'build', { ms: 31000, result: 'cap', costUsd: 1 }),
    ]
    const { attempts } = foldTicketPipeline('x/01', events, { planned: ['make lint', 'make test'] })
    expect(attempts).toHaveLength(1)
    const [a] = attempts
    expect(a).toMatchObject({ n: 1, result: 'cap', cap: 5 })
    const pass = a.passes[0]
    const state = Object.fromEntries(pass.boxes.map((b) => [b.key, b.state]))
    expect(state.impl).toBe('pass')
    expect(state['check:make lint']).toBe('fail')
    expect(state['check:make test']).toBe('idle')
    expect(state.grader).toBe('idle')
    expect(state['review:review']).toBe('idle')
    expect(pass.short).toBe('lint red')
    expect(pass.fail).toMatchObject({ gate: 'static checks' })
    expect(pass.fail?.why).toContain('exit code 1')
    const lint = pass.boxes.find((b) => b.key === 'check:make lint')!
    expect(lint.detail).toMatchObject({ kind: 'check', code: 1, outputFile: `.werk/runs/${BUILD}/check-1-1.txt` })
  })

  test('the stages layout draws implement, static checks, then one stage-two column', () => {
    const events = [
      start(0, 'build', {}),
      ...stagesPass(1, { passEnd: { green: true, grade: [{ card: 'a', score: 5, gap: '' }], review: [], checks: [] } }),
    ]
    const [pass] = foldTicketPipeline('x/01', events, { planned: ['make lint', 'make test'] }).attempts[0].passes
    expect(pass.columns.map((c) => c.title)).toEqual(['Implement', 'Static checks', 'Checks + Grader + Review'])
    expect(pass.green).toBe(true)
    expect(pass.fail).toBeUndefined()
  })

  test('a grader gap names the card, its score, and the cause the next pass named', () => {
    const events = [
      start(0, 'build', {}),
      ...stagesPass(1, {
        passEnd: {
          green: false,
          failure: 'grade',
          gate: { gate: 'grader', cards: ['c1'] },
          grade: [
            { card: 'c1', score: 2, gap: 'no test' },
            { card: 'c2', score: 5, gap: '' },
          ],
          checks: [],
        },
      }),
      ...stagesPass(2, {
        at: 40,
        passEnd: { green: true, causeOfLast: { cause: 'spec-gap', why: 'card is silent' }, grade: [], review: [], checks: [] },
      }),
    ]
    const [p1, p2] = foldTicketPipeline('x/01', events, { planned: ['make lint', 'make test'] }).attempts[0].passes
    expect(p1.short).toBe('grader gap on #c1')
    expect(p1.fail?.cause).toEqual({ cause: 'spec-gap', why: 'card is silent' })
    expect(p1.boxes.find((b) => b.key === 'grader')).toMatchObject({ state: 'fail', detail: { kind: 'grader', gate: 3 } })
    expect(p1.fail?.why).toBe('c1 scored 2 of 5, under the gate of 3')
    expect(p2.green).toBe(true)
  })

  test('a running pass shows running boxes and counts only live sessions as running', () => {
    const events = [start(0, 'build', {}), start(0, 'pass', { pass: 1 }), start(1, 'session', { pass: 1, name: 'pass-1' })]
    const live = foldTicketPipeline('x/01', events, { live: true }).attempts[0]
    expect(live.result).toBe('running')
    expect(live.passes[0].boxes[0]).toMatchObject({ state: 'run' })
    const dead = foldTicketPipeline('x/01', events, { live: false }).attempts[0]
    expect(dead.result).toBe('unfinished')
    expect(dead.passes[0].boxes[0].state).toBe('idle')
  })

  test('a grader that ended before the pass record is waiting, not green', () => {
    const events = [
      start(0, 'build', {}),
      start(0, 'pass', { pass: 1 }),
      start(1, 'session', { pass: 1, name: 'grade-1' }),
      end(5, 'session', { pass: 1, name: 'grade-1', ms: 4000, result: 'ok' }),
    ]
    const box = foldTicketPipeline('x/01', events, { live: true }).attempts[0].passes[0].boxes.find((b) => b.key === 'grader')!
    expect(box.state).toBe('wait')
    expect(box.note).toContain('written when the row ends')
  })

  test('a flaky check is green and says so; a rerun counts its wall time twice', () => {
    const events = [
      start(0, 'build', {}),
      start(0, 'pass', { pass: 1 }),
      start(1, 'check', { pass: 1, name: 'make test' }),
      end(3, 'check', { pass: 1, name: 'make test', ms: 2000, result: 'red', code: 1 }),
      start(4, 'check', { pass: 1, name: 'make test' }),
      end(6, 'check', { pass: 1, name: 'make test', ms: 2000, result: 'ok', code: 0, rerun: true }),
    ]
    const box = foldTicketPipeline('x/01', events, { live: true }).attempts[0].passes[0].boxes.find((b) => b.key === 'check:make test')!
    expect(box).toMatchObject({ state: 'pass', ms: 4000 })
    expect(box.note).toContain('flaky')
  })

  test('a held-out session and another ticket are not attempts', () => {
    const other = { ...start(0, 'build', {}), payload: { build: 'z', ticket: 'y/02', step: 'build' } } as PipelineEvent
    const heldout = {
      ...start(0, 'session', { name: 'heldout-author-01' }),
      payload: { build: 'x-heldout', ticket: 'x/01', step: 'session', name: 'heldout-author-01' },
    } as PipelineEvent
    expect(foldTicketPipeline('x/01', [other, heldout]).attempts).toEqual([])
  })

  test('two builds are two attempts, in start order, numbered from 1', () => {
    const later = (e: PipelineEvent, id: string): PipelineEvent =>
      ({ ...e, payload: { ...(e.payload as object), build: id } }) as PipelineEvent
    const b2 = [later(start(500, 'build', {}), 'b2'), later(end(510, 'build', { ms: 1, result: 'green' }), 'b2')]
    const b1 = [start(0, 'build', {}), end(10, 'build', { ms: 1, result: 'stopped' })]
    const { attempts } = foldTicketPipeline('x/01', [...b2, ...b1])
    expect(attempts.map((a) => [a.n, a.build, a.result])).toEqual([
      [1, 'b1', 'stopped'],
      [2, 'b2', 'green'],
    ])
  })

  test('failures of a looping builder, a merge clash and a broken step land on a box', () => {
    const mk = (gate: Record<string, unknown>, pass = 1) => [
      start(0, 'build', {}),
      ...stagesPass(pass, { passEnd: { green: false, failure: String(gate.gate), gate, checks: [] } }),
    ]
    const short = (gate: Record<string, unknown>) =>
      foldTicketPipeline('x/01', mk(gate), { planned: ['make lint', 'make test'] }).attempts[0].passes[0]
    expect(short({ gate: 'merge', name: 'git merge main' }).short).toBe('merge clash with the main line')
    expect(short({ gate: 'looping' }).short).toBe('builder looping')
    expect(short({ gate: 'step', name: 'grader' }).boxes.find((b) => b.key === 'grader')?.state).toBe('fail')
    expect(short({ gate: 'step', name: 'review' }).boxes.find((b) => b.key === 'review:review')?.state).toBe('fail')
    const rev = short({ gate: 'review', findings: [{ area: 'tests', severity: 'HIGH' }] })
    expect(rev.short).toBe('review blocked on tests')
    expect(rev.fail?.why).toBe('1 blocking finding in tests')
    expect(rev.boxes.find((b) => b.key === 'review:review')?.state).toBe('fail')
    expect(rev.boxes.find((b) => b.key === 'impl')?.state).toBe('pass')
  })

  test('pass notes carry the facts that no box holds', () => {
    const rec = {
      green: false,
      failure: 'check',
      gate: { gate: 'check', name: 'make lint' },
      flakyChecks: ['make test'],
      infra: 'no disk',
      free: true,
      freed: 1,
      deferred: ['c1'],
      gateOfLast: { gate: 'merge' },
      silent: true,
      checks: [],
    }
    const p = foldTicketPipeline('x/01', [start(0, 'build', {}), ...stagesPass(2, { lintRed: true, passEnd: rec })]).attempts[0].passes[0]
    expect(p.notes.join(' ')).toContain('Flaky')
    expect(p.notes.join(' ')).toContain('no disk')
    expect(p.notes.join(' ')).toContain('spec gap')
    expect(p.notes.join(' ')).toContain('deferred to a follow-up')
    expect(p.notes.join(' ')).toContain('red merge')
    expect(p.notes.join(' ')).toContain('silent')
  })

  test('the failure record, the repair rung, masked tests and waived lines are pass notes, and a free pass is grey (#build-failure-record)', () => {
    const notes = (extra: Record<string, unknown>) => {
      const rec = { green: false, failure: 'check', gate: { gate: 'check', name: 'make lint' }, checks: [], ...extra }
      return foldTicketPipeline('x/01', [start(0, 'build', {}), ...stagesPass(1, { lintRed: true, passEnd: rec })]).attempts[0].passes[0]
    }
    const env = notes({
      failureRecord: { class: 'env', charged: false, why: 'the machine could not start a process (EAGAIN)' },
      rung: 'fresh',
      masked: ['old test'],
      waived: ['kid'],
    })
    expect(env.uncounted).toBe('infra')
    expect(env.notes.join(' ')).toContain(
      'Failure record: env, does not count against the cap. the machine could not start a process (EAGAIN)',
    )
    expect(env.notes.join(' ')).toContain('The next row is told so.')
    expect(env.notes.join(' ')).toContain('masked: old test')
    expect(env.notes.join(' ')).toContain("waived the grader's line on #kid")
    expect(notes({ failureRecord: { class: 'conflict', charged: false, why: '' } }).uncounted).toBe('conflict')
    expect(notes({ failureRecord: { class: 'person-gap', charged: false, why: '' } }).uncounted).toBe('spec-gap')
    const stop = notes({ failureRecord: { class: 'code', charged: true, why: 'red' }, rung: 'stop' })
    expect(stop.uncounted).toBeUndefined()
    expect(stop.notes.join(' ')).toContain('the build stopped')
  })

  test('a red pass with no gate says so', () => {
    const p = foldTicketPipeline('x/01', [
      start(0, 'build', {}),
      ...stagesPass(1, { passEnd: { green: false, failure: 'check', checks: [] } }),
    ]).attempts[0].passes[0]
    expect(p.short).toBe('failed: check')
  })
})

describe('an older sequential pass', () => {
  test('draws each step in its own column, in the order they ran', () => {
    const events = [
      start(0, 'build', {}),
      start(0, 'pass', { pass: 1 }),
      start(0, 'session', { pass: 1, name: 'pass-1' }),
      end(10, 'session', { pass: 1, name: 'pass-1', ms: 10000, result: 'ok' }),
      start(11, 'check', { pass: 1, name: 'make test' }),
      end(15, 'check', { pass: 1, name: 'make test', ms: 4000, result: 'ok', code: 0 }),
      start(16, 'session', { pass: 1, name: 'grade-1' }),
      end(20, 'session', { pass: 1, name: 'grade-1', ms: 4000, result: 'ok' }),
      ...['design', 'maintainability', 'tests', 'security', 'performance'].flatMap((a) => [
        start(21, 'session', { pass: 1, name: `review-${a}-1` }),
        end(30, 'session', { pass: 1, name: `review-${a}-1`, ms: 9000, result: 'ok' }),
      ]),
      end(31, 'pass', { pass: 1, ms: 31000, result: 'green', pass_end: { green: true, grade: [], review: [], checks: [] } }),
    ]
    const [p] = foldTicketPipeline('x/01', events, { planned: ['make test'] }).attempts[0].passes
    expect(p.columns.map((c) => c.title)).toEqual(['Implement', 'Checks', 'Grader', 'Review'])
    expect(p.columns[3].keys).toHaveLength(5)
  })
})

describe('the review box of a build with one review session', () => {
  const finding = { area: 'tests', severity: 'MEDIUM', file: 'a.ts', line: 3, impact: 'nothing asserts the new branch' }
  const withReview = (passEnd: Record<string, unknown>) => [
    start(0, 'build', {}),
    ...stagesPass(1),
    start(26, 'session', { pass: 1, name: 'review-1' }),
    end(40, 'session', { pass: 1, name: 'review-1', ms: 14000, result: 'ok', costUsd: 0.1 }),
    end(41, 'pass', { pass: 1, ms: 41000, result: passEnd.green ? 'green' : 'red', pass_end: passEnd }),
  ]
  const fold = (events: PipelineEvent[]) =>
    foldTicketPipeline('x/01', events, { planned: ['make lint', 'make test'] }).attempts[0].passes[0]

  test('the one review session is one green box with its findings, not five boxes that never started', () => {
    const p = fold(withReview({ green: true, grade: [], review: [finding], checks: [] }))
    expect(p.boxes.filter((b) => b.kind === 'review').map((b) => b.key)).toEqual(['review:review'])
    expect(p.boxes.find((b) => b.key === 'review:review')).toMatchObject({
      state: 'pass',
      label: 'Review',
      ms: 14000,
      detail: { kind: 'review', findings: [{ area: 'tests', severity: 'MEDIUM' }] },
    })
    expect(p.columns.map((c) => c.title).at(-1)).toBe('Review')
  })

  test('a blocking finding of any area fails the one box, not the builder', () => {
    const blocking = { ...finding, severity: 'HIGH' }
    const p = fold(
      withReview({
        green: false,
        failure: 'review',
        gate: { gate: 'review', findings: [blocking] },
        grade: [],
        review: [blocking],
        checks: [],
      }),
    )
    expect(p.boxes.find((b) => b.key === 'review:review')?.state).toBe('fail')
    expect(p.boxes.find((b) => b.key === 'impl')?.state).toBe('pass')
  })

  test('a review that returned nothing readable fails its box', () => {
    const p = fold(withReview({ green: false, failure: 'step', gate: { gate: 'step', name: 'review' }, review: null, checks: [] }))
    expect(p.boxes.find((b) => b.key === 'review:review')?.state).toBe('fail')
  })
})

describe('the visual judge box (#pipe-visual-review)', () => {
  const visualPass = (o: { ended?: boolean; passEnd?: Record<string, unknown> }) => [
    start(0, 'build', {}),
    ...stagesPass(1),
    start(31, 'session', { pass: 1, name: 'visual-1' }),
    ...(o.ended ? [end(40, 'session', { pass: 1, name: 'visual-1', ms: 9000, result: 'ok', costUsd: 0.5 })] : []),
    ...(o.passEnd ? [end(41, 'pass', { pass: 1, ms: 41000, result: o.passEnd.green ? 'green' : 'red', pass_end: o.passEnd })] : []),
  ]
  const box = (events: PipelineEvent[]) =>
    foldTicketPipeline('x/01', events, { planned: ['make lint', 'make test'], live: true }).attempts[0].passes[0].boxes.find(
      (b) => b.key === 'review:visual',
    )

  test('a pass with no changed screen shows no visual box', () => {
    expect(box([start(0, 'build', {}), ...stagesPass(1, { passEnd: { green: true, grade: [], review: [], checks: [] } })])).toBeUndefined()
  })

  test('a running judge runs, and an ended one waits for the row', () => {
    expect(box(visualPass({}))?.state).toBe('run')
    expect(box(visualPass({ ended: true }))?.state).toBe('wait')
  })

  test('a blocking finding fails the box and names the visual area as the cause', () => {
    const finding = { area: 'visual', severity: 'HIGH', file: 'home.png', impact: 'the title overlaps the button' }
    const events = visualPass({
      ended: true,
      passEnd: {
        green: false,
        failure: 'review',
        gate: { gate: 'review', findings: [{ area: 'visual', severity: 'HIGH' }] },
        grade: [],
        review: [],
        visual: [finding],
        checks: [],
      },
    })
    const p = foldTicketPipeline('x/01', events, { planned: ['make lint', 'make test'] }).attempts[0].passes[0]
    const v = p.boxes.find((b) => b.key === 'review:visual')!
    expect(v).toMatchObject({
      state: 'fail',
      label: 'Visual',
      detail: { kind: 'review', area: 'visual', findings: [{ severity: 'HIGH', file: 'home.png' }], costUsd: 0.5 },
    })
    expect(p.short).toBe('review blocked on visual')
  })

  test('a judge with no readable answer fails its box; no finding passes it', () => {
    expect(
      box(
        visualPass({
          ended: true,
          passEnd: { green: false, failure: 'step', gate: { gate: 'step', name: 'visual judge' }, visual: null, checks: [] },
        }),
      )?.state,
    ).toBe('fail')
    expect(box(visualPass({ ended: true, passEnd: { green: true, grade: [], review: [], visual: [], checks: [] } }))?.state).toBe('pass')
  })
})

describe('the held-out box (#val-heldout, #ui-board-pipeline)', () => {
  const ownSteps = [
    { id: '15.1', result: 'fail' },
    { id: '15.2', result: 'pass', proven: true },
  ]
  const redPass = {
    green: false,
    failure: 'check',
    gate: { gate: 'check', name: 'held-out step 15.1' },
    grade: [],
    review: [],
    checks: [],
    ownSteps,
  }
  const pass = (passEnd: Record<string, unknown>) =>
    foldTicketPipeline('x/01', [start(0, 'build', {}), ...stagesPass(1, { passEnd })], { planned: ['make lint', 'make test'] }).attempts[0]
      .passes[0]

  test('a red held-out step fails the held-out box, and the builder box stays green', () => {
    const p = pass(redPass)
    const held = p.boxes.find((b) => b.key === 'heldout')!
    expect(held).toMatchObject({ state: 'fail', label: 'Held-out', detail: { kind: 'heldout', steps: ownSteps } })
    expect(held.fail?.why).toBe('held-out step 15.1 failed')
    expect(p.boxes.find((b) => b.key === 'impl')).toMatchObject({ state: 'pass' })
    expect(p.boxes.find((b) => b.key === 'impl')?.fail).toBeUndefined()
    expect(p.short).toBe('held-out step 15.1 red')
  })

  test('the held-out box has its own column after the checks, the grader and the review', () => {
    const p = pass(redPass)
    expect(p.columns.map((c) => c.title).at(-1)).toBe('Held-out')
    expect(p.columns.at(-1)?.keys).toEqual(['heldout'])
  })

  test('steps that all pass make a green box, and a pass that ran none shows none', () => {
    expect(
      pass({ green: true, grade: [], review: [], checks: [], ownSteps: [{ id: '15.2', result: 'pass' }] }).boxes.find(
        (b) => b.key === 'heldout',
      )?.state,
    ).toBe('pass')
    expect(pass({ green: true, grade: [], review: [], checks: [] }).boxes.find((b) => b.key === 'heldout')).toBeUndefined()
  })
})

describe('the resolve session box (#build-conflict-agent)', () => {
  const session = (sec: number, name: string, ms = 1000) => [
    start(sec, 'session', { pass: 1, name }),
    end(sec + 1, 'session', { pass: 1, name, ms, result: 'ok', costUsd: 0.1 }),
  ]
  const build = (events: PipelineEvent[], passEnd: Record<string, unknown>) =>
    foldTicketPipeline('x/01', [
      start(0, 'build', { cap: 5 }),
      start(0, 'pass', { pass: 1 }),
      ...events,
      end(30, 'pass', { pass: 1, ms: 30000, result: passEnd.green ? 'green' : 'red', pass_end: passEnd }),
    ]).attempts[0].passes[0]

  test('a pass that only settled a conflict shows the resolve box in the place of the builder', () => {
    const p = build([...session(1, 'resolve-1'), ...session(3, 'resolve-1-again', 2000)], {
      green: true,
      grade: [],
      checks: [],
      resolve: { ok: true, files: ['a.ts'] },
    })
    const box = p.boxes.find((b) => b.key === 'impl')!
    expect(box).toMatchObject({ label: 'Resolve', kind: 'resolve', state: 'pass', ms: 3000 })
    expect(box.detail).toMatchObject({ costUsd: 0.2 })
    expect(p.boxes.filter((b) => b.label === 'Implement')).toHaveLength(0)
    expect(p.columns[0].title).toBe('Resolve')
    expect(p.notes.join(' ')).toContain('A resolve session settled a merge conflict in: a.ts. This row ran no builder and no new review.')
  })

  test('a merge the session cannot settle after the builder fails its own box', () => {
    const p = build([...session(1, 'pass-1'), ...session(3, 'resolve-1')], {
      green: false,
      failure: 'merge',
      gate: { gate: 'merge', name: 'git merge main' },
      checks: [],
      resolve: { ok: false, files: ['a.ts'], why: 'two names' },
    })
    expect(p.boxes.find((b) => b.key === 'impl')).toMatchObject({ label: 'Implement', state: 'pass' })
    const box = p.boxes.find((b) => b.key === 'resolve')!
    expect(box).toMatchObject({ state: 'fail', note: 'It did not settle the merge, so the builder took the work.' })
    expect(box.detail).toMatchObject({ error: 'two names' })
    expect(p.short).toBe('merge clash with the main line')
  })
})

test('a check label drops the make prefix', () => {
  expect(checkLabel('make test-coverage')).toBe('test-coverage')
  expect(checkLabel('pnpm lint')).toBe('pnpm lint')
})
