import { expect, test } from 'bun:test'
import { unitTestArgs } from './run-config.ts'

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
