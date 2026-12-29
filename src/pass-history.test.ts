import { describe, expect, test } from 'bun:test'
import { checkRuns, flakyRunFiles, gateText, historyRows, historySection, passSignals, runsIndex, testKey } from './pass-history.ts'
import type { CheckRun, HistoryPass } from './pass-history.ts'
import type { PipelineEvent } from './pipeline.ts'
import V012 from './testing/v0-12-passes.json'

/** The pass records of ticket v0/12 in the run that parked it at its cap, trimmed to the fields
 *  the history reads, across its six builds. */
const v012 = V012 as unknown as HistoryPass[]
const LAST = 'v0-12-1797539307334'

const pass = (o: Partial<HistoryPass> & { pass: number }): HistoryPass => ({
  ticket: 't/1',
  loopRun: 'B1',
  at: '2026-12-01T00:00:00.000Z',
  ms: 1,
  costUsd: 0,
  green: false,
  ...o,
})

describe('the patterns across passes (#build-stateless)', () => {
  test('v0/12: the held-out step that flips, the checks green only on rerun, the tests red twice, the repeated gates', () => {
    expect(passSignals(v012, LAST)).toEqual([
      'Held-out step 12.5 went red again after a green run 2 times: red (B4 P1, B4 P2) → green (B5 P1) → red (B6 P3) → green (B6 P6) → red (B6 P7). Its result changed between passes.',
      'Check `make test` was red, then green on its rerun of the same commit, in B2 P1, B6 P3.',
      'Check `make e2e` was red, then green on its rerun of the same commit, in B6 P7.',
      'Test `e2e/home.e2e.ts › a page that reconnects after a server restart shows a card added while the server was down` was red in B6 P2, B6 P7 (green on rerun).',
      'Test `serve > the lock goes when the server is stopped` was red in B6 P3 (green on rerun), B6 P5.',
      'Grader: unrecorded-decision failed 2 passes: B1 P1, B1 P2.',
      'Merge conflict with the main line failed 2 passes: B6 P1, B6 P4.',
    ])
  })

  test('only the passes of one build: plain pass names, and no line for a step that never flips', () => {
    const passes = [
      pass({
        pass: 1,
        gate: { gate: 'check', name: 'held-out step 3.1' },
        ownSteps: [
          { id: '3.1', result: 'fail' },
          { id: '3.2', result: 'pass' },
        ],
      }),
      pass({
        pass: 2,
        gate: { gate: 'check', name: 'held-out step 3.1' },
        ownSteps: [
          { id: '3.1', result: 'fail' },
          { id: '3.2', result: 'binder-error' },
        ],
      }),
    ]
    expect(passSignals(passes, 'B1')).toEqual(['Held-out step 3.1 was red in every run: P1, P2.'])
  })

  test('a step green, then red once, flips once; one red test and one failed gate make no line', () => {
    const passes = [
      pass({
        pass: 1,
        ownSteps: [{ id: '1.1', result: 'pass' }],
        gate: { gate: 'check', name: 'make test' },
        failureRecord: { class: 'code', charged: true, fingerprint: 'a', why: '', redTests: ['x > y'] },
      }),
      pass({ pass: 2, ownSteps: [{ id: '1.1', result: 'fail' }], gate: { gate: 'check', name: 'held-out step 1.1' } }),
    ]
    expect(passSignals(passes)).toEqual([
      'Held-out step 1.1 went red again after a green run once: green (P1) → red (P2). Its result changed between passes.',
    ])
  })
})

describe('a held-out step green only on its second run (#val-heldout-own-rerun)', () => {
  test('the patterns name it flaky, and its row says so in the rerun column and the steps column', () => {
    const passes = [
      pass({
        pass: 1,
        gate: { gate: 'review', findings: [{ area: 'tests', severity: 'HIGH' }] },
        flakySteps: ['12.5'],
        ownSteps: [{ id: '12.5', result: 'pass', flaky: true }],
      }),
    ]
    expect(passSignals(passes)).toEqual([
      'Held-out step 12.5 was red, then green when its test ran once more on the same candidate, in P1: it is flaky. Make the code it tests stable.',
    ])
    expect(historyRows(passes)[0]).toBe('| P1 | red | review: tests HIGH | – | – | held-out step 12.5 | green 12.5 (flaky) |')
  })
})

describe('one row per pass', () => {
  test('v0/12: a row per pass, oldest first, each a few hundred characters at most', () => {
    const rows = historyRows(v012, LAST)
    expect(rows).toHaveLength(15)
    expect(rows.every((r) => r.length < 700)).toBe(true)
    expect(rows[0]).toBe('| B1 P1 | red | grader: unrecorded-decision 2/5 | – | – | – | – |')
    expect(rows[8]).toBe('| B6 P1 | red | merge conflict with the main line | conflict, free | – | – | – |')
    expect(rows[13]).toStartWith('| B6 P6 | red | review: visual HIGH | judge, charged | builder-error: The serve child printed')
    expect(rows[14]).toContain('| B6 P7 | red | held-out step 12.5 | code, charged | false-finding:')
    expect(rows[14]).toContain('`make e2e` (red first: e2e/home.e2e.ts › a page that reconnects')
    expect(rows[14]).toEndWith('| red 12.5; green 12.1 12.2 12.3 12.4 |')
    expect(rows[5]).toContain('red 12.1 12.5; green 12.2 12.3 12.4')
    expect(rows[6]).toContain('red 12.1 (repeated) 12.5 (repeated)')
  })

  test('every gate in words, the free classes, and the infra and also-failed parts', () => {
    const g = (gate: HistoryPass['gate'], o: Partial<HistoryPass> = {}) => gateText(pass({ pass: 1, gate, ...o }))
    expect(g({ gate: 'merge', name: 'git merge main' })).toBe('merge `git merge main`')
    expect(g({ gate: 'grader', cards: ['a', 'b'] }, { grade: [{ card: 'a', score: 2 }] })).toBe('grader: a 2/5, b')
    expect(g({ gate: 'step', name: 'grader' })).toBe('the grader step could not judge')
    expect(g({ gate: 'silence' })).toBe('silence')
    expect(g(undefined, { failure: 'died' })).toBe('died')
    expect(g(undefined)).toBe('unknown')
    expect(g({ gate: 'check', name: 'make test' }, { alsoFailed: [{ gate: 'grader', cards: ['c'] }] })).toBe(
      'check `make test` + grader: c',
    )
    expect(gateText(pass({ pass: 1, green: true }))).toBe('')

    const [free, uncounted, bare] = historyRows([
      pass({ pass: 1, gate: { gate: 'grader', cards: ['c'] }, free: true, causeOfLast: { cause: 'spec-gap', why: 'a | b\nc' } }),
      pass({ pass: 2, gate: { gate: 'check', name: 'make test' }, uncounted: 'infra', infra: 'the check timed out' }),
      pass({ pass: 3, gate: { gate: 'timeout' } }),
    ])
    expect(free).toBe('| P1 | red | grader: c | spec gap, free | spec-gap: a / b c | – | – |')
    expect(uncounted).toBe('| P2 | red | infra: the check timed out — check `make test` | infra, free | – | – | – |')
    expect(bare).toBe('| P3 | red | timeout | – | – | – | – |')
  })

  test('a long list of red tests never cuts off that werk killed the check', () => {
    const [row] = historyRows([
      pass({
        pass: 1,
        gate: { gate: 'check', name: 'make test' },
        infra: 'killed after 300000ms',
        failureRecord: {
          class: 'infra',
          charged: false,
          fingerprint: 'f',
          why: 'w',
          redTests: Array.from({ length: 12 }, (_, i) => `a slow test ${i}`),
        },
      }),
    ])
    expect(row).toContain('| infra: killed after 300000ms — check `make test` — red tests: a slow test 0;')
  })

  test('a long cell is cut with an ellipsis', () => {
    const [row] = historyRows([
      pass({
        pass: 1,
        gate: { gate: 'check', name: 'make test' },
        failureRecord: { class: 'code', charged: true, fingerprint: 'f', why: '', redTests: ['t'.repeat(400)] },
      }),
    ])
    expect(row).toContain('…')
    expect(row.length).toBeLessThan(300)
  })
})

describe('the logs on disk', () => {
  const events = [
    {
      seq: 1,
      at: '',
      actor: 'agent',
      type: 'step.ended',
      payload: {
        build: 'B1',
        ticket: 't',
        step: 'check',
        pass: 2,
        name: 'make e2e',
        ms: 1,
        result: 'red',
        file: '.werk/runs/B1/check-2-4.txt',
      },
    },
    {
      seq: 2,
      at: '',
      actor: 'agent',
      type: 'step.ended',
      payload: {
        build: 'B1',
        ticket: 't',
        step: 'check',
        pass: 2,
        name: 'make e2e',
        ms: 1,
        result: 'ok',
        rerun: true,
        file: '.werk/runs/B1/check-2-4-rerun.txt',
      },
    },
    {
      seq: 3,
      at: '',
      actor: 'agent',
      type: 'step.ended',
      payload: { build: 'B2', ticket: 't', step: 'check', pass: 1, name: 'make test', ms: 1, result: 'ok', file: 'x' },
    },
    {
      seq: 4,
      at: '',
      actor: 'agent',
      type: 'step.ended',
      payload: { build: 'B1', ticket: 't', step: 'pass', pass: 2, ms: 1, result: 'red' },
    },
    {
      seq: 5,
      at: '',
      actor: 'agent',
      type: 'step.started',
      payload: { build: 'B1', ticket: 't', step: 'check', pass: 2, name: 'make e2e' },
    },
  ] as unknown as PipelineEvent[]

  test('the check runs of the given builds, and the red first run of a flaky check', () => {
    const runs = checkRuns(events, new Set(['B1']))
    expect(runs).toEqual([
      { build: 'B1', pass: 2, cmd: 'make e2e', file: '.werk/runs/B1/check-2-4.txt', ok: false, rerun: false },
      { build: 'B1', pass: 2, cmd: 'make e2e', file: '.werk/runs/B1/check-2-4-rerun.txt', ok: true, rerun: true },
    ])
    expect(flakyRunFiles(pass({ pass: 2, flakyChecks: ['make e2e'] }), runs)).toEqual(['.werk/runs/B1/check-2-4.txt'])
    expect(flakyRunFiles(pass({ pass: 2 }), runs)).toEqual([])
  })

  test('the index names each folder, its red runs and reruns, and what each kind of file holds', () => {
    const runs: CheckRun[] = checkRuns(events, new Set(['B1']))
    const text = runsIndex(
      [
        {
          loopRun: 'B1',
          dir: '/p/.werk/runs/B1',
          files: [
            'pass-1.jsonl',
            'resolve-1.jsonl',
            'check-2-4.txt',
            'check-2-4-rerun.txt',
            'merge-7204-0.txt',
            'grade-2.jsonl',
            'review-2.jsonl',
            'report-2/report.md',
            'shots-2/a.png',
            'live.jsonl',
          ],
        },
      ],
      runs,
      (p) => `P${p.pass}`,
    )
    expect(text).toContain('- `/p/.werk/runs/B1` — red runs: check-2-4.txt (P2, `make e2e`); reruns: check-2-4-rerun.txt green')
    for (const kind of [
      'pass-<n>.jsonl',
      'resolve-<n>.jsonl',
      'check-<n>-<m>.txt',
      'check-<n>-<m>-rerun.txt',
      'merge-<s>-<m>.txt',
      'grade-<n>.jsonl',
      'review-<n>.jsonl',
      'report-<n>/',
      'shots-<n>/',
    ])
      expect(text).toContain(`- ${kind}`)
  })

  test('never a held-out folder, and no legend line for a held-out file', () => {
    expect(runsIndex([{ loopRun: 'v0-heldout', dir: '/p/.werk/runs/v0-heldout', files: ['binder-own-12-3.jsonl'] }], [], () => '')).toBe('')
    expect(runsIndex([{ loopRun: 'B1', dir: '/p/.werk/heldout/v0', files: ['steps.md'] }], [], () => '')).toBe('')
    const text = runsIndex(
      [{ loopRun: 'B1', dir: '/p/.werk/runs/B1', files: ['pass-1.jsonl', 'pass-heldout-1.jsonl', 'live.jsonl'] }],
      [],
      () => '',
    )
    expect(text).toContain('- `/p/.werk/runs/B1`\n')
    expect(text).not.toMatch(/heldout|binder/)
    // Only the folder's own name and its parent's count: a project that lives under such a name still shows.
    expect(runsIndex([{ loopRun: 'B1', dir: '/home/bound/p/.werk/runs/B1', files: ['pass-1.jsonl'] }], [], () => '')).toContain(
      '/home/bound/p/.werk/runs/B1',
    )
  })
})

describe('the section', () => {
  test('empty before the first pass', () => {
    expect(historySection({ passes: [] })).toBe('')
  })

  test('v0/12: the patterns above the table, the build legend, the logs below', () => {
    const s = historySection({
      passes: v012,
      current: LAST,
      folders: [{ loopRun: LAST, dir: `/p/.werk/runs/${LAST}`, files: ['pass-1.jsonl'] }],
    })
    expect(s).toStartWith('## Earlier passes of this ticket\n')
    expect(s.indexOf('### Patterns across passes')).toBeLessThan(s.indexOf('### Passes'))
    expect(s.indexOf('### Passes')).toBeLessThan(s.indexOf('### Logs'))
    expect(s).toContain('- Held-out step 12.5 went red again after a green run 2 times')
    expect(s).toContain('this build is B6.')
    expect(s).toContain('| Pass | Result | Failed on | Class | Cause named | Green only on rerun | Held-out steps |')
    expect(s).toContain(`- \`/p/.werk/runs/${LAST}\``)
    expect(s).not.toContain('older passes are left out')
  })

  test('a new build sees the passes of the one before it, under build names', () => {
    const s = historySection({ passes: [pass({ pass: 1, gate: { gate: 'silence' } })], current: 'B2' })
    expect(s).toContain('this build is B2.')
    expect(s).toContain('| B1 P1 | red | silence |')
    expect(s).toContain('### Patterns across passes\n\nNone:')
    expect(s).not.toContain('### Logs')
  })

  test('only the last twenty passes are rows, and the patterns still read every pass', () => {
    const passes = Array.from({ length: 25 }, (_, i) => pass({ pass: i + 1, gate: { gate: 'check', name: 'make test' } }))
    const s = historySection({ passes, current: 'B1' })
    expect(s).toContain('5 older passes are left out.')
    expect(s).not.toContain('| P5 |')
    expect(s).toContain('| P6 |')
    expect(s).toContain('Check `make test` failed 25 passes')
  })

  test('a test name keeps no line and column', () => {
    expect(testKey('e2e/a.e2e.ts:94:1 › reconnects')).toBe('e2e/a.e2e.ts › reconnects')
    expect(testKey('serve > the lock goes')).toBe('serve > the lock goes')
  })
})
