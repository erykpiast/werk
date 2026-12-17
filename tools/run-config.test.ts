import { expect, test } from 'bun:test'
import { browserTestMatch, unitTestArgs } from './run-config.ts'

test('the unit run uses four workers and a 15 second limit by default', () => {
  expect(unitTestArgs([], {})).toEqual(['test', '--parallel=4', '--timeout=15000'])
})

test('a limit from the check replaces the default, and a bad one is ignored', () => {
  expect(unitTestArgs([], { WERK_TEST_TIMEOUT_MS: '30000' })).toContain('--timeout=30000')
  expect(unitTestArgs([], { WERK_TEST_TIMEOUT_MS: 'abc' })).toContain('--timeout=15000')
  expect(unitTestArgs([], { WERK_TEST_TIMEOUT_MS: '-5' })).toContain('--timeout=15000')
})

test('the files the caller names come last', () => {
  expect(unitTestArgs(['a.test.ts', 'b.test.ts'], {}).slice(-2)).toEqual(['a.test.ts', 'b.test.ts'])
})

test('the browser run loads only the .e2e.ts suffix, from the product folder and, when it exists, the binder folder', () => {
  expect(browserTestMatch(false)).toEqual(['e2e/**/*.e2e.ts'])
  expect(browserTestMatch(true)).toEqual(['e2e/**/*.e2e.ts', 'held-out/**/*.e2e.ts'])
  for (const pattern of browserTestMatch(true)) expect(pattern.endsWith('.e2e.ts')).toBe(true)
})
