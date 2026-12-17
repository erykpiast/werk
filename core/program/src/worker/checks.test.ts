import { expect, test } from 'bun:test'
import type { Runner, StartSpec } from '@werk/runner-port'
import { runCheck } from './checks.ts'

/** A runner whose process ends only when it is stopped, or when `endAfterMs` has passed. It records the spec it was started with. */
function runner(endAfterMs?: number): Runner & { spec?: StartSpec } {
  const made: Runner & { spec?: StartSpec } = {
    async start(spec) {
      made.spec = spec
      let finish: (code: number | null) => void = () => {}
      const exited = new Promise<number | null>((resolve) => {
        finish = resolve
      })
      if (endAfterMs !== undefined) setTimeout(() => finish(0), endAfterMs)
      return {
        pid: 1,
        alive: () => true,
        output: async function* () {},
        write() {},
        closeInput() {},
        async stop() {
          finish(null)
        },
        exited,
      }
    },
  }
  return made
}

const signal = new AbortController().signal

test('with a high load a check that reaches its time limit runs another round, and is killed at the end of the third', async () => {
  const run = await runCheck(runner(), '/w', 'test', signal, undefined, {}, { limitMs: 30, load: () => 2 })
  expect(run.rounds).toBe(3)
  expect(run.timedOut).toBe(true)
  expect(run.couldNotRun).toBe(true)
  expect(run.wallMs).toBeGreaterThanOrEqual(85)
  expect(run.output).toContain('check infrastructure')
  expect(run.output).toContain('3 rounds')
})

test('on a quiet machine a check is killed after one round, naming the time it ran', async () => {
  const run = await runCheck(runner(), '/w', 'test', signal, undefined, {}, { limitMs: 30, load: () => 0.1 })
  expect(run.rounds).toBe(1)
  expect(run.timedOut).toBe(true)
  expect(run.couldNotRun).toBe(true)
  expect(run.output).toMatch(/killed at its time limit after \d+ s, 1 round of/)
})

test('a machine that gets quiet during the second round kills the check at its end', async () => {
  const loads = [2, 2, 0.1]
  const run = await runCheck(runner(), '/w', 'test', signal, undefined, {}, { limitMs: 30, load: () => loads.shift() ?? 0 })
  // The first reading sets the per-test limit as the check starts, the second ends round one, the third ends round two.
  expect(run.rounds).toBe(2)
})

test('a check that ends inside its limit is not timed out', async () => {
  const run = await runCheck(runner(5), '/w', 'test', signal, undefined, {}, { limitMs: 500, load: () => 2 })
  expect(run).toMatchObject({ code: 0, rounds: 1, timedOut: false, couldNotRun: false })
})

test("the per-test limit given at load 1.0 per processor is 30 seconds, and a person's own setting wins", async () => {
  const given = runner(1)
  await runCheck(given, '/w', 'test', signal, undefined, {}, { limitMs: 500, load: () => 1.0 })
  expect(given.spec?.env.WERK_TEST_TIMEOUT_MS).toBe('30000')

  const quiet = runner(1)
  await runCheck(quiet, '/w', 'test', signal, undefined, {}, { limitMs: 500, load: () => 0.2 })
  expect(quiet.spec?.env.WERK_TEST_TIMEOUT_MS).toBe('15000')

  process.env.WERK_TEST_TIMEOUT_MS = '7000'
  try {
    const own = runner(1)
    await runCheck(own, '/w', 'test', signal, undefined, {}, { limitMs: 500, load: () => 1.0 })
    expect(own.spec?.env.WERK_TEST_TIMEOUT_MS).toBe('7000')
  } finally {
    delete process.env.WERK_TEST_TIMEOUT_MS
  }
})
