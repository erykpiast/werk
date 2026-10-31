import { describe, expect, test } from 'bun:test'
import { canStartBuild, isBusy, loadPerCore, waitQuiet } from './load.ts'

describe('machine load', () => {
  test('load is read per core, and a machine at 70% of its cores is busy', () => {
    expect(loadPerCore(5, 10)).toBe(0.5)
    expect(isBusy(0.69)).toBe(false)
    expect(isBusy(0.7)).toBe(true)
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
})
