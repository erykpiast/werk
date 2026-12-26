import { describe, expect, test } from 'bun:test'
import { columnTitle, layoutColumns, type Interval, type StepKind } from './pipeline-layout.ts'

const step = (key: string, kind: StepKind) => ({ key, kind })
const t = (s: number, e: number): Interval => ({ s, e })

const STEPS = [
  step('impl', 'implement'),
  step('lint', 'static'),
  step('types', 'static'),
  step('test', 'check'),
  step('grader', 'grader'),
  step('rev', 'review'),
]

describe('the columns follow the recorded times', () => {
  test('the stages layout: static checks together, then tests, grader and review together', () => {
    const times = new Map([
      ['impl', t(0, 10)],
      ['lint', t(11, 15)],
      ['types', t(11, 14)],
      ['test', t(16, 40)],
      ['grader', t(16, 30)],
      ['rev', t(17, 35)],
    ])
    expect(layoutColumns(STEPS, times)).toEqual([['impl'], ['lint', 'types'], ['test', 'grader', 'rev']])
  })

  test('an older sequential layout: checks, then grader, then review', () => {
    const times = new Map([
      ['impl', t(0, 10)],
      ['lint', t(11, 12)],
      ['types', t(12, 13)],
      ['test', t(13, 20)],
      ['grader', t(20, 30)],
      ['rev', t(30, 40)],
    ])
    expect(layoutColumns(STEPS, times)).toEqual([['impl'], ['lint'], ['types'], ['test'], ['grader'], ['rev']])
  })

  test('a running step stays open, so a later start joins its column', () => {
    const times = new Map([
      ['impl', t(0, 10)],
      ['test', t(11, Infinity)],
      ['grader', t(12, Infinity)],
    ])
    expect(layoutColumns(STEPS.slice(0, 1).concat(STEPS.slice(3, 5)), times)).toEqual([['impl'], ['test', 'grader']])
  })
})

describe('a step that never ran', () => {
  const ran = new Map([
    ['impl', t(0, 10)],
    ['lint', t(11, 12)],
  ])

  test('without a reference it takes the column of its stage, or a new one in stage order', () => {
    const cols = layoutColumns(STEPS, ran)
    expect(cols).toEqual([['impl'], ['lint', 'types'], ['test', 'grader', 'rev']])
  })

  test('a reference that ran the checks one after the other is ignored, so the stages layout shows', () => {
    const reference = [['impl'], ['lint'], ['types'], ['test'], ['grader'], ['rev']]
    expect(layoutColumns(STEPS, ran, reference)).toEqual([['impl'], ['lint', 'types'], ['test', 'grader', 'rev']])
  })

  test('a reference that put the tests before the static checks is ignored too', () => {
    const reference = [['impl'], ['test', 'grader', 'rev'], ['lint', 'types']]
    expect(layoutColumns(STEPS, ran, reference)).toEqual([['impl'], ['lint', 'types'], ['test', 'grader', 'rev']])
  })

  test('a pass that has run nothing yet draws the stages layout', () => {
    const none = new Map([['impl', t(0, Infinity)]])
    expect(layoutColumns(STEPS, none, [['impl'], ['lint'], ['types'], ['test'], ['grader'], ['rev']])).toEqual([
      ['impl'],
      ['lint', 'types'],
      ['test', 'grader', 'rev'],
    ])
  })

  test('with a reference that shares a column with a step that ran, it joins that column', () => {
    const reference = [['impl'], ['lint', 'types'], ['test', 'grader', 'rev']]
    expect(layoutColumns(STEPS, ran, reference)).toEqual([['impl'], ['lint', 'types'], ['test', 'grader', 'rev']])
  })
})

describe('column titles', () => {
  test('name the kinds in a column in a fixed order', () => {
    expect(columnTitle(['review', 'check', 'grader'])).toBe('Checks + Grader + Review')
    expect(columnTitle(['static'])).toBe('Static checks')
    expect(columnTitle(['implement'])).toBe('Implement')
  })
})
