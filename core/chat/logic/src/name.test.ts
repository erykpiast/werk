import { expect, test } from 'bun:test'
import { nameProblem, turnNameProblem } from './name.ts'

test('a name of letters, digits, dots, dashes and underscores is fit', () => {
  for (const name of ['chat', 'Chat-2', 'a_b.c', 'x.y.z']) expect(nameProblem(name)).toBeUndefined()
})

test('a slash, a leading dot, two dots, an empty name or a non-text name is refused', () => {
  for (const name of ['a/b', '../x', '..', '.hidden', 'a..b', 'a b', '', 'a\\b']) expect(nameProblem(name)).toBeString()
  expect(nameProblem(undefined)).toBeString()
  expect(nameProblem(3)).toBeString()
})

test('a turn name is short and plain: letters, digits, dashes and underscores, up to 40', () => {
  for (const name of ['t1', 'turn_2-a', 'a'.repeat(40)]) expect(turnNameProblem(name)).toBeUndefined()
  for (const name of ['', 'a b', 'a/b', '<b>', 'a'.repeat(41), 'é']) expect(turnNameProblem(name)).toBeString()
  expect(turnNameProblem(undefined)).toBeString()
})
