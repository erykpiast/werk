import { expect, test } from 'bun:test'
import type { MachineFacts } from '@werk/build'
import type { WorkerContext } from './context.ts'
import { readMachine, waitHealthy } from './machine.ts'

const healthy: MachineFacts = { load1: 1, cpus: 8, processes: 10, processLimit: 1000 }
const busy: MachineFacts = { ...healthy, load1: 20 }

function context(signal = new AbortController().signal) {
  const recorded: { type: string; waiting?: boolean }[] = []
  const ctx = {
    signal,
    waiters: { count: 0 },
    log() {},
    client: { record: async (event: { type: string; waiting?: boolean }) => void recorded.push(event) },
  } as unknown as WorkerContext
  return { ctx, recorded }
}

test('a healthy machine needs no wait and writes nothing to the board', async () => {
  const { ctx, recorded } = context()
  expect(await waitHealthy(ctx, { read: () => healthy, sleep: async () => {} })).toBe(true)
  expect(recorded).toEqual([])
})

test('the run waits every 30 seconds with no limit, shows it on the board, and goes on when the machine is healthy', async () => {
  const { ctx, recorded } = context()
  const reads = [busy, busy, busy, healthy]
  const sleeps: number[] = []
  const ok = await waitHealthy(ctx, { read: () => reads.shift() as MachineFacts, sleep: async (ms) => void sleeps.push(ms) })
  expect(ok).toBe(true)
  expect(sleeps).toEqual([30000, 30000, 30000])
  expect(recorded).toEqual([
    { type: 'board:run-waiting', waiting: true },
    { type: 'board:run-waiting', waiting: false },
  ])
  expect(ctx.waiters.count).toBe(0)
})

test('a stop of the run ends the wait', async () => {
  const stop = new AbortController()
  const { ctx, recorded } = context(stop.signal)
  const ok = await waitHealthy(ctx, {
    read: () => busy,
    sleep: async () => stop.abort(),
  })
  expect(ok).toBe(false)
  expect(recorded.at(-1)).toEqual({ type: 'board:run-waiting', waiting: false })
  const done = context(stop.signal)
  expect(await waitHealthy(done.ctx, { read: () => busy, sleep: async () => {} })).toBe(false)
})

test("the machine read gives a load, the processors and the user's processes against the limit", () => {
  const facts = readMachine()
  expect(facts.cpus).toBeGreaterThan(0)
  expect(facts.processes).toBeGreaterThan(0)
  expect(facts.load1).toBeGreaterThanOrEqual(0)
})

test('a load that the setting gives stands in for the machine load', () => {
  expect(readMachine({ WERK_MACHINE_LOAD: '3.5' }).load1).toBe(3.5)
  expect(readMachine({ WERK_MACHINE_LOAD: '' }).load1).toBeGreaterThanOrEqual(0)
})
