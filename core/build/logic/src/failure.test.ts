import { expect, test } from 'bun:test'
import { cutFailure, FAILURE_LIMIT, failureText } from './failure.ts'

test('a short failure stays whole', () => {
  expect(cutFailure('boom')).toBe('boom')
})

test('a long failure keeps its end and says how much was cut', () => {
  const text = `${'a'.repeat(5000)}END`
  const cut = cutFailure(text)
  expect(cut.endsWith('END')).toBe(true)
  expect(cut).toContain('[the first 1003 characters are cut]')
  expect(cut.length).toBeLessThan(FAILURE_LIMIT + 60)
})

test('a failure text names the step that failed and holds the end of its output', () => {
  const text = failureText('make test', `${'x'.repeat(9000)}\nlast line\n`)
  expect(text).toContain('make test failed:')
  expect(text.endsWith('last line')).toBe(true)
  expect(text).toContain('characters are cut]')
  expect(failureText('make lint', 'bad\n')).toBe('make lint failed:\nbad')
})
