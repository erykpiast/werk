import { cpus, loadavg, userInfo } from 'node:os'
import { HEALTH_CHECK_MS, isHealthy, type MachineFacts } from '@werk/build'
import type { WorkerContext } from './context.ts'

/** A person's own reading of the one-minute load, which stands in for the machine's. The test run sets it, so that no test waits on the real load of the machine it runs on. */
export const LOAD_SETTING = 'WERK_MACHINE_LOAD'

/** Reads what #build-machine-healthy asks of the machine: the one-minute load, the processors, and the user's processes against the user's limit. A read that fails counts as no pressure. */
export function readMachine(env: Record<string, string | undefined> = process.env): MachineFacts {
  const set = env[LOAD_SETTING]
  const given = set === undefined || set.trim() === '' ? Number.NaN : Number(set)
  const user = userInfo().username
  const table = Bun.spawnSync(['ps', '-U', user, '-o', 'pid='], { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' })
  const processes =
    table.exitCode === 0
      ? table.stdout
          .toString()
          .split('\n')
          .filter((line) => line.trim() !== '').length
      : 0
  const limit = Bun.spawnSync(['sh', '-c', 'ulimit -u'], { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' })
  const asked = Number(limit.stdout.toString().trim())
  return {
    load1: Number.isFinite(given) ? given : (loadavg()[0] ?? 0),
    cpus: Math.max(1, cpus().length),
    processes,
    processLimit: Number.isFinite(asked) && asked > 0 ? asked : null,
  }
}

export interface MachineDeps {
  read(): MachineFacts
  sleep(ms: number, signal: AbortSignal): Promise<void>
}

const realDeps: MachineDeps = {
  read: readMachine,
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(done, ms)
      function done() {
        clearTimeout(timer)
        signal.removeEventListener('abort', done)
        resolve()
      }
      signal.addEventListener('abort', done, { once: true })
    }),
}

/**
 * Waits until the machine is healthy, looking every 30 seconds with no time limit (#build-machine-healthy). The board shows the run as waiting for a healthy
 * machine while it waits, and a stop of the run ends the wait. Returns whether the machine is healthy: false means the run was stopped.
 */
export async function waitHealthy(ctx: WorkerContext, deps: MachineDeps = realDeps): Promise<boolean> {
  if (ctx.signal.aborted) return false
  if (isHealthy(deps.read())) return true
  const waiting = (on: boolean) => ctx.client.record({ type: 'board:run-waiting', waiting: on })
  ctx.waiters.count++
  await waiting(true)
  ctx.log('waiting for a healthy machine')
  try {
    for (;;) {
      await deps.sleep(HEALTH_CHECK_MS, ctx.signal)
      if (ctx.signal.aborted) return false
      if (isHealthy(deps.read())) return true
    }
  } finally {
    ctx.waiters.count--
    if (ctx.waiters.count === 0) await waiting(false).catch(() => {})
  }
}
