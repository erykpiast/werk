import { describe, expect, test } from 'bun:test'
import { CAUSE_LABEL, coveredSteps, finalFollowUps, groupJudged, groupLines, sortedGroups, afterRepair } from './final-sort-text.ts'
import type { RedGroup } from './final-sort-text.ts'

describe('the groups of judged steps (#val-heldout-final-sort)', () => {
  test('put the steps of one named cause together, and keep each other step on its own', () => {
    const judged = [
      { id: '01.1', name: '01.1 a', verdict: 'product' as const, why: 'no list' },
      { id: '01.2', name: '01.2 b', verdict: 'test' as const, why: 'old text' },
      { id: '02.1', name: '02.1 c', verdict: 'product' as const, why: 'no list either' },
      { id: '03.1', name: '03.1 d', why: '' },
    ]
    expect(groupJudged(judged, [{ cause: 'the list is not saved', steps: ['01.1', '02.1'] }])).toEqual([
      { summary: 'the list is not saved', steps: ['01.1 a', '02.1 c'], cause: 'product', why: 'no list' },
      { summary: 'old text', steps: ['01.2 b'], cause: 'test', why: '' },
      { summary: 'no cause given', steps: ['03.1 d'], why: '' },
    ])
  })

  test('split a named cause that holds two verdicts, so a follow-up carries product faults only', () => {
    const judged = [
      { id: '01.1', name: '01.1 a', verdict: 'product' as const, why: 'p' },
      { id: '01.2', name: '01.2 b', verdict: 'question' as const, why: 'q' },
    ]
    expect(groupJudged(judged, [{ cause: 'one drawer', steps: ['01.1', '01.2'] }]).map((g) => [g.cause, g.steps])).toEqual([
      ['product', ['01.1 a']],
      ['question', ['01.2 b']],
    ])
  })

  test('are none for no red step', () => {
    expect(groupJudged([], [])).toEqual([])
  })
})

describe('the digest lines', () => {
  const groups: RedGroup[] = [
    { summary: 'boom', steps: ['09.1 x'], why: 'the sort session failed: timeout' },
    { summary: 'request is not a function', steps: ['01.1 a', '02.1 b'], cause: 'test', why: 'the test calls the client wrongly' },
    { summary: 'port in use', steps: ['05.1 e'], cause: 'environment', why: '' },
    { summary: 'unknown card', steps: ['03.1 c'], cause: 'product', why: 'the command rejects a removed card' },
    { summary: 'no notice', steps: ['04.1 d', '04.2 d2'], cause: 'product', why: 'w' },
  ]

  test('list product defects first, then by cause, then the groups with no cause, larger groups first', () => {
    expect(sortedGroups(groups).map((g) => g.summary)).toEqual([
      'no notice',
      'unknown card',
      'request is not a function',
      'port in use',
      'boom',
    ])
  })

  test('show each group with its cause, what it shares, its why and its steps', () => {
    const text = groupLines(groups).join('\n')
    expect(text).toContain('The red steps have 5 causes:')
    expect(text).toContain(`- ${CAUSE_LABEL.test}, 2 steps: request is not a function — the test calls the client wrongly`)
    expect(text).toContain('  - red: 01.1 a\n  - red: 02.1 b')
    expect(text).toContain(`- ${CAUSE_LABEL.environment}, 1 step: port in use\n`)
    expect(text).toContain('- no cause named, 1 step: boom — the sort session failed: timeout')
    expect(text.indexOf('unknown card')).toBeLessThan(text.indexOf('request is not a function'))
  })

  test('say one cause in the singular', () => {
    expect(groupLines([groups[3]])[0]).toBe('The red steps have 1 cause:')
  })

  test('read a record from before the judge, which names the shared error', () => {
    const old = { error: 'boom', steps: ['01.1 a'], why: '' } as unknown as RedGroup
    expect(groupLines([old])[2]).toBe('- no cause named, 1 step: boom')
  })

  test('are none with no group', () => {
    expect(groupLines([])).toEqual([])
  })
})

describe('the steps that have their follow-up (#val-heldout-followup-once)', () => {
  const red = [{ id: '01.1', text: 'Scenario: rename' }]
  const carrier = (o: object = {}) => ({ steps: ['01.1'], text: 'Path:\nScenario: rename\n', noBuilder: false, ...o })
  const covered = (...followUps: ReturnType<typeof carrier>[]) => [...coveredSteps(red, followUps)]

  test('are those a follow-up with a builder carries, or one whose file cannot be read', () => {
    expect(covered(carrier())).toEqual(['01.1'])
    expect(covered(carrier({ text: undefined }))).toEqual(['01.1'])
    expect(covered(carrier({ steps: ['02.1'] }))).toEqual([])
  })

  test('are not those of a parked follow-up that no builder had, until a second one carries the step', () => {
    expect(covered(carrier({ noBuilder: true }))).toEqual([])
    expect(covered(carrier({ noBuilder: true }), carrier({ noBuilder: true }))).toEqual(['01.1'])
  })

  test('are not those whose step was rewritten since the follow-up was written', () => {
    expect(covered(carrier({ text: 'Scenario: the old words' }))).toEqual([])
  })
})

describe('finalFollowUps (#val-heldout-final-followup)', () => {
  const red = [
    { id: '01.1', ticket: 'v0/01', name: '01.1 rename' },
    { id: '01.2', ticket: 'v0/01', name: '01.2 move' },
    { id: '02.1', ticket: 'v0/02', name: '02.1 delete' },
    { id: '03.1', ticket: 'v0/03', name: '03.1 open' },
  ]
  const group = (steps: string[], cause?: RedGroup['cause']): RedGroup => ({ summary: 'e', steps, ...(cause ? { cause } : {}), why: '' })

  test('a product group files one follow-up under the ticket that owns most of its steps', () => {
    expect(finalFollowUps([group(['02.1 delete', '01.1 rename', '01.2 move'], 'product')], red, new Set())).toEqual([
      { source: 'v0/01', steps: ['02.1', '01.1', '01.2'] },
    ])
  })

  test('a group of another cause, or with no cause named, files nothing', () => {
    const groups = [
      group(['01.1 rename'], 'test'),
      group(['01.2 move'], 'step'),
      group(['02.1 delete'], 'environment'),
      group(['03.1 open']),
    ]
    expect(finalFollowUps(groups, red, new Set())).toEqual([])
  })

  test('a step that already had a follow-up in this run files nothing again', () => {
    expect(finalFollowUps([group(['01.1 rename', '02.1 delete'], 'product')], red, new Set(['01.1']))).toEqual([
      { source: 'v0/02', steps: ['02.1'] },
    ])
    expect(finalFollowUps([group(['01.1 rename'], 'product')], red, new Set(['01.1']))).toEqual([])
  })

  test('a tie on the most steps goes to the ticket of the first step', () => {
    expect(finalFollowUps([group(['02.1 delete', '01.1 rename'], 'product')], red, new Set())).toEqual([
      { source: 'v0/02', steps: ['02.1', '01.1'] },
    ])
  })

  test('a group step that names no red step is left out', () => {
    expect(finalFollowUps([group(['09.9 gone', '03.1 open'], 'product')], red, new Set())).toEqual([{ source: 'v0/03', steps: ['03.1'] }])
  })
})

describe('the record after a wrong test is written again (#val-heldout-judge-wrong-test)', () => {
  const group = (steps: string[]) => ({ summary: 's', steps, cause: 'test' as const, why: '' })
  const last = { id: 'r/02', green: false, failed: ['01.1 a'], groups: [group(['01.1 a'])], passed: ['02.1'], commit: 'abc' }
  const step = { id: '01.1', name: '01.1 a' }

  test('a green step leaves the red steps and its group, and the run is green', () => {
    expect(afterRepair(last, step, { result: 'pass', detail: '' })).toEqual({
      id: 'r/02',
      green: true,
      passed: ['02.1', '01.1'],
      commit: 'abc',
    })
  })

  test('other red steps and steps not run keep the run not green', () => {
    const more = { ...last, failed: ['01.1 a', '01.2 b'], groups: [group(['01.1 a', '01.2 b'])], binderErrors: ['03.1 c: no'] }
    expect(afterRepair(more, step, { result: 'pass', detail: '' })).toMatchObject({
      green: false,
      failed: ['01.2 b'],
      groups: [group(['01.2 b'])],
      binderErrors: ['03.1 c: no'],
    })
  })

  test('a step still red changes nothing', () => {
    expect(afterRepair(last, step, { result: 'fail', detail: 'saw nothing' })).toBe(last)
  })

  test('a step that did not run is not run, with the reason', () => {
    expect(afterRepair(last, step, { result: 'not-run', detail: 'no test' })).toEqual({
      id: 'r/02',
      green: false,
      binderErrors: ['01.1 a: no test'],
      passed: ['02.1'],
      commit: 'abc',
    })
  })
})
