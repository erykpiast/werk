import { describe, expect, test } from 'bun:test'
import { canStartBuild, HEALTHY_POLL_MS, isBusy, isHealthy, loadPerCore, MAX_CHECK_ROUNDS, nextCheckRound, TEST_LIMIT_MS, testLimitMs, waitHealthy, waitQuiet } from './load.ts'

describe('machine load', () => {
  test('load is read per core, and a machine at 70% of its cores is busy', () => {
    expect(loadPerCore(5, 10)).toBe(0.5)
    expect(isBusy(0.69)).toBe(false)
    expect(isBusy(0.7)).toBe(true)
  })

  test('a check that reached its limit runs another round only on a busy machine, and at most three rounds in all (#build-check-load-limit)', () => {
    expect(nextCheckRound(1, 0.69)).toBe(false)
    expect(nextCheckRound(1, 0.7)).toBe(true)
    expect(nextCheckRound(MAX_CHECK_ROUNDS - 1, 5)).toBe(true)
    expect(nextCheckRound(MAX_CHECK_ROUNDS, 5)).toBe(false)
  })

  test('the per-test limit is the quiet limit on a quiet machine, and grows with the load up to three times (#build-check-load-limit)', () => {
    expect(testLimitMs(0.69)).toBe(TEST_LIMIT_MS)
    expect(testLimitMs(0.7)).toBe(TEST_LIMIT_MS * 2)
    expect(testLimitMs(1.39)).toBe(TEST_LIMIT_MS * 2)
    expect(testLimitMs(1.4)).toBe(TEST_LIMIT_MS * 3)
    expect(testLimitMs(9)).toBe(TEST_LIMIT_MS * 3)
  })

  test('a build starts on a free slot and a quiet machine; the first one always starts', () => {
    expect(canStartBuild(0, 3, true)).toBe(true)
    expect(canStartBuild(1, 3, true)).toBe(false)
    expect(canStartBuild(1, 3, false)).toBe(true)
    expect(canStartBuild(3, 3, false)).toBe(false)
  })

  test('a wait ends when the load falls, or at its limit with the answer no', async () => {
    const reads = [1, 0.9, 0.4]
    let slept = 0
    expect(await waitQuiet(60_000, () => reads.shift() ?? 0, async () => void slept++)).toBe(true)
    expect(slept).toBe(2)
    expect(await waitQuiet(0, () => 1, async () => {})).toBe(false)
    expect(await waitQuiet(60_000, () => 0.1)).toBe(true)
  })

  test('a machine is healthy for a new build only when its load is below its processor count and its processes below 80% of the limit (#build-machine-healthy)', () => {
    expect(isHealthy(7.9, 8, 0.79)).toBe(true)
    expect(isHealthy(8, 8, 0.1)).toBe(false)
    expect(isHealthy(1, 8, 0.8)).toBe(false)
  })

  test('a wait for a healthy machine reads both facts together every 30 seconds (#build-machine-healthy)', async () => {
    const reads = [false, false, true]
    const slept: number[] = []
    const healthy = await waitHealthy(undefined, () => reads.shift()!, async (ms) => void slept.push(ms))
    expect(healthy).toBe(true)
    expect(slept).toEqual([HEALTHY_POLL_MS, HEALTHY_POLL_MS])
    expect(HEALTHY_POLL_MS).toBe(30_000)
  })

  test('a wait for a healthy machine has no time limit (#build-machine-healthy)', async () => {
    // A day of unhealthy reads, every 30 seconds: the wait still does not give up.
    let reads = 0
    const day = (24 * 60 * 60_000) / HEALTHY_POLL_MS
    const healthy = await waitHealthy(undefined, () => ++reads > day, async () => {})
    expect(healthy).toBe(true)
    expect(reads).toBe(day + 1)
  })

  test('a stop of the run ends the wait for a healthy machine (#build-machine-healthy)', async () => {
    const ac = new AbortController()
    const waiting = waitHealthy(ac.signal, () => false)
    setTimeout(() => ac.abort(), 10)
    const t0 = Date.now()
    expect(await waiting).toBe(false)
    expect(Date.now() - t0).toBeLessThan(HEALTHY_POLL_MS)
  })
})
