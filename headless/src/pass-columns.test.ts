import { expect, test } from 'bun:test'
import type { DrawerBuild, DrawerStep } from '@werk/wire'
import { passColumns, passOf, passStarts, stageName, stagesOf } from './pass-columns.ts'

const T0 = Date.parse('2026-01-01T00:00:00Z')
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString()
/** A step from second `from` to second `to`; no end is a step that still runs. */
const step = (id: string, kind: string, label: string, from: number, to: number | undefined, fields: Partial<DrawerStep> = {}): DrawerStep => ({
  id: `w-01.b1.${id}`,
  kind,
  label,
  startedAt: at(from),
  ...(to === undefined ? {} : { endedAt: at(to), wallMs: (to - from) * 1000, result: 'green' }),
  ...fields,
})
const build = (steps: DrawerStep[]): DrawerBuild => ({ n: 1, startedAt: at(0), steps, grades: [] })
const names = (columns: ReturnType<typeof passColumns>) => columns.map((column) => column.map((box) => `${box.name}:${box.state}`))

/** Pass 1 - 1 of the card's example: Implement, then Types and Lint together, then Tests, Grader and Review together. Pass 1 - 2 stops at Types. */
const example = () =>
  build([
    step('p1', 'pass', 'pass 1', 0, 60),
    step('p1.agent', 'agent', 'builder pass 1', 1, 10, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p1.check-types', 'check', 'make types', 11, 20, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p1.check-lint', 'check', 'make lint', 12, 21, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p1.check-test', 'check', 'make test', 30, 40, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p1.grade', 'grade', 'grade of pass 1', 31, 45, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p1.review', 'review', 'review of pass 1', 32, 50, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p2', 'pass', 'pass 2', 100, 130),
    step('p2.agent', 'agent', 'builder pass 2', 101, 110, { parent: 'w-01.b1.p2', pass: 2 }),
    step('p2.check-types', 'check', 'make types', 111, 125, { parent: 'w-01.b1.p2', pass: 2, result: 'red' }),
    step('p2.check-lint', 'check', 'make lint', 112, 120, { parent: 'w-01.b1.p2', pass: 2 }),
  ])

test('steps that ran at the same time share one column, and the others get one column each', () => {
  expect(names(passColumns(example(), 1))).toEqual([
    ['Implement:passed'],
    ['types:passed', 'lint:passed'],
    ['test:passed', 'Grader:passed', 'Review:passed'],
  ])
})

test('the stages that an earlier pass ran and this pass did not go to the right as boxes that never started', () => {
  expect(names(passColumns(example(), 2))).toEqual([
    ['Implement:passed'],
    ['types:failed', 'lint:passed'],
    ['test:never-started', 'Grader:never-started', 'Review:never-started'],
  ])
})

test('a running step takes every step that starts after it into its column', () => {
  const running = build([
    step('p1', 'pass', 'pass 1', 0, undefined),
    step('p1.agent', 'agent', 'builder pass 1', 1, undefined, { pass: 1, parent: 'w-01.b1.p1' }),
    step('p1.check-types', 'check', 'make types', 50, 60, { pass: 1, parent: 'w-01.b1.p1' }),
  ])
  expect(names(passColumns(running, 1))).toEqual([['Implement:running', 'types:passed']])
})

test('the newest earlier pass counts first, and an older pass adds only the stages that no newer pass had', () => {
  const three = build([
    step('p1', 'pass', 'pass 1', 0, 10),
    step('p1.check-lint', 'check', 'make lint', 1, 5, { pass: 1 }),
    step('p1.check-types', 'check', 'make types', 6, 9, { pass: 1 }),
    step('p1.check-test', 'check', 'make test', 10, 12, { pass: 1 }),
    step('p2', 'pass', 'pass 2', 20, 30),
    step('p2.check-lint', 'check', 'make lint', 21, 25, { pass: 2 }),
    step('p2.check-types', 'check', 'make types', 26, 29, { pass: 2 }),
    step('p3', 'pass', 'pass 3', 40, 50),
    step('p3.check-lint', 'check', 'make lint', 41, 45, { pass: 3, result: 'red' }),
  ])
  expect(names(passColumns(three, 3))).toEqual([['lint:failed'], ['types:never-started'], ['test:never-started']])
})

test('a step with no number takes the number in its id, else the latest pass that started before it, else the first', () => {
  const b = build([step('p1', 'pass', 'pass 1', 0, 10), step('p2', 'pass', 'pass 2', 20, 30)])
  const starts = passStarts(b)
  const bare = (id: string, from: number) => ({ id, kind: 'overseer', label: 'overseer call', startedAt: at(from) }) satisfies DrawerStep
  expect(passOf({ ...bare('w-01.b1.p2.call', 21) }, starts)).toBe(2)
  expect(passOf(bare('w-01.b1.call', 25), starts)).toBe(2)
  expect(passOf(bare('w-01.b1.call', 15), starts)).toBe(1)
  expect(passOf(bare('w-01.b1.call', 5), starts)).toBe(1)
  expect(passOf({ ...bare('w-01.b1.call', 25), pass: 7 }, starts)).toBe(7)
  expect(passOf(bare('w-01.b1.call', 25), new Map())).toBe(1)
})

test('the picture draws the stages of a pass, not the pass itself, its sessions, its reruns or the author of the held-out steps', () => {
  const b = build([
    step('p1', 'pass', 'pass 1', 0, 60),
    step('p1.check-types', 'check', 'make types', 1, 5, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p1.check-types.rerun', 'check', 'make types, once more', 5, 6, { parent: 'w-01.b1.p1.check-types', pass: 1 }),
    step('p1.grade', 'grade', 'grade', 7, 9, { parent: 'w-01.b1.p1', pass: 1 }),
    step('p1.grade.s1', 'agent', 'grader', 7, 9, { parent: 'w-01.b1.p1.grade', pass: 1 }),
    step('steps', 'step-author', 'step author', 0, 30),
  ])
  expect(stagesOf(b).map((s) => s.kind)).toEqual(['check', 'grade'])
})

test('a stage is named for what it does', () => {
  const named = (kind: string, label: string) => stageName(step('x', kind, label, 0, 1))
  expect(named('agent', 'builder pass 1')).toBe('Implement')
  expect(named('grade', 'g')).toBe('Grader')
  expect(named('review', 'r')).toBe('Review')
  expect(named('visual', 'v')).toBe('Visual judge')
  expect(named('held-out', 'h')).toBe('Held-out steps')
  expect(named('check', 'make lint')).toBe('lint')
  expect(named('merge', 'merge of w/01')).toBe('merge of w/01')
})
