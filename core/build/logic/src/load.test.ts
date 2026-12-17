import { expect, test } from 'bun:test'
import { anotherRound, BUSY_LOAD, CHECK_ROUNDS, isBusy, isHealthy, testLimitMs } from './load.ts'

test('a machine is busy from 0.7 load per processor', () => {
  expect(isBusy(BUSY_LOAD - 0.01)).toBe(false)
  expect(isBusy(BUSY_LOAD)).toBe(true)
})

test('a check runs another round only on a busy machine, and never past three rounds', () => {
  expect(anotherRound(1, 0.1)).toBe(false)
  expect(anotherRound(1, 2)).toBe(true)
  expect(anotherRound(CHECK_ROUNDS - 1, 2)).toBe(true)
  expect(anotherRound(CHECK_ROUNDS, 2)).toBe(false)
})

test('the per-test limit is 15 s when quiet, 30 s at load 1.0, and at most 45 s', () => {
  expect(testLimitMs(0)).toBe(15000)
  expect(testLimitMs(0.69)).toBe(15000)
  expect(testLimitMs(0.7)).toBe(30000)
  expect(testLimitMs(1.0)).toBe(30000)
  expect(testLimitMs(1.39)).toBe(30000)
  expect(testLimitMs(1.4)).toBe(45000)
  expect(testLimitMs(9)).toBe(45000)
})

test('a machine is healthy below its processor count in load and below 80 percent of the process limit', () => {
  const quiet = { load1: 1, cpus: 8, processes: 100, processLimit: 1000 }
  expect(isHealthy(quiet)).toBe(true)
  expect(isHealthy({ ...quiet, load1: 8 })).toBe(false)
  expect(isHealthy({ ...quiet, processes: 799 })).toBe(true)
  expect(isHealthy({ ...quiet, processes: 800 })).toBe(false)
  expect(isHealthy({ ...quiet, processes: 1e9, processLimit: null })).toBe(true)
})
