import { expect, test } from 'bun:test'
import { fingerprintOf, REPEAT_WARNING, redIds, withRepeatWarning } from './fingerprint.ts'

test('the red ids hold the checks, the tests and the grade lines, once each and sorted, and fall back to the step', () => {
  expect(redIds({ step: 'check', ids: ['test:t:b', 'check:t', 'check:t'], lines: ['scope'] })).toEqual(['check:t', 'line:scope', 'test:t:b'])
  expect(redIds({ step: 'review' })).toEqual(['step:review'])
})

test('the fingerprint is the tree and the sorted ids, so the order of the ids does not matter', () => {
  expect(fingerprintOf('abc', ['b', 'a'])).toBe('abc|a,b')
  expect(fingerprintOf('abc', ['a', 'b'])).toBe(fingerprintOf('abc', ['b', 'a']))
  expect(fingerprintOf('abd', ['a', 'b'])).not.toBe(fingerprintOf('abc', ['a', 'b']))
})

test('the first repeat puts the warning before the last failure, and no other count does', () => {
  expect(withRepeatWarning('make test failed', 1)).toBe(`${REPEAT_WARNING}\n\nmake test failed`)
  expect(withRepeatWarning(undefined, 1)).toBe(REPEAT_WARNING)
  expect(withRepeatWarning('make test failed', 0)).toBe('make test failed')
  expect(withRepeatWarning('make test failed', 2)).toBe('make test failed')
})
