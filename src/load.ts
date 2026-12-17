/**
 * Machine load, as the pipeline reads it. Builds, merge checks and held-out runs share one
 * machine, and a test that passes in 5 s alone can pass the time limit when many of them run
 * together. Two rules read the load: a new build starts only on a quiet machine, and a red
 * check runs again only when the machine is quiet (#ms-fail-cause-load, #build-parallel-load).
 */
import { spawnSync } from 'node:child_process'
import { cpus, loadavg } from 'node:os'

/** The one-minute load average per core, from which a machine counts as busy. */
export const BUSY_LOAD = 0.7
/** How long a rerun waits for the machine to settle, at most. 0 turns the wait off. */
export const QUIET_WAIT_MS = Number(process.env.WERK_LOAD_WAIT_MS ?? 120_000)
const QUIET_POLL_MS = 5_000

/** Load average per core: 1 means every core has a task waiting for it. */
export const loadPerCore = (load = loadavg()[0], cores = cpus().length) => load / Math.max(1, cores)

export const isBusy = (perCore = loadPerCore()) => perCore >= BUSY_LOAD

/** The most rounds of its time limit that one check runs, the first included. A check that
 *  reaches its limit on a busy machine runs another round; on a quiet machine it ends there,
 *  so a test that is really stuck costs one round (#build-check-load-limit). */
export const MAX_CHECK_ROUNDS = 3

/** The per-test limit of the unit test runner on a quiet machine. */
export const TEST_LIMIT_MS = 15_000

/** Whether a check that reached its limit after `rounds` rounds runs another one. */
export const nextCheckRound = (rounds: number, perCore = loadPerCore()) => rounds < MAX_CHECK_ROUNDS && isBusy(perCore)

/** The per-test limit for a check that starts now: the quiet limit, times one more for each
 *  busy step of load per core, at most MAX_CHECK_ROUNDS times (#build-check-load-limit). */
export const testLimitMs = (perCore = loadPerCore()) =>
  TEST_LIMIT_MS * (isBusy(perCore) ? Math.min(MAX_CHECK_ROUNDS, 1 + Math.floor(perCore / BUSY_LOAD)) : 1)

/** A build starts when a slot is free and the machine is quiet. The first build always starts:
 *  a run with nothing building would otherwise wait on the load that other work made. */
export const canStartBuild = (running: number, max: number, busy: boolean) => running < max && (running === 0 || !busy)

/** The share of the per-user process limit from which the machine counts as unhealthy: a fork
 *  can fail with EAGAIN before the limit is reached (#build-watchdog). */
export const PROCESS_PRESSURE = 0.8

/** The share of the per-user process limit in use, or 0 when it cannot be read. */
export function processPressure(): number {
  try {
    const limitOut = spawnSync('sh', ['-c', 'sysctl -n kern.maxprocperuid 2>/dev/null || ulimit -u'], { encoding: 'utf8' }).stdout.trim()
    const limit = Number(limitOut)
    if (!Number.isFinite(limit) || limit <= 0) return 0
    const count = spawnSync('ps', ['-U', String(process.getuid?.() ?? ''), '-o', 'pid='], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l.trim()).length
    return count / limit
  } catch {
    return 0
  }
}

/** How often a wait for a healthy machine reads the machine again (#build-machine-healthy). */
export const HEALTHY_POLL_MS = 30_000

/** #build-machine-healthy: the one-minute load average is below the number of processors, and
 *  the user's processes are below PROCESS_PRESSURE of the user's process limit. */
export const isHealthy = (load = loadavg()[0], cores = cpus().length, pressure = processPressure()) =>
  load < Math.max(1, cores) && pressure < PROCESS_PRESSURE

/** A sleep that a stop ends early. */
const sleepUnless = (signal: AbortSignal | undefined) => (ms: number) =>
  new Promise<void>((r) => {
    const t = setTimeout(done, ms)
    function done() {
      clearTimeout(t)
      signal?.removeEventListener('abort', done)
      r()
    }
    signal?.addEventListener('abort', done, { once: true })
  })

/** #build-machine-healthy: wait until the machine is healthy, reading both facts together every
 *  HEALTHY_POLL_MS. The wait has no time limit: only a stop ends it early. Says whether it is
 *  healthy now; false means the stop ended it. */
export async function waitHealthy(
  signal?: AbortSignal,
  healthy: () => boolean = () => isHealthy(),
  sleep = sleepUnless(signal),
): Promise<boolean> {
  while (!signal?.aborted) {
    if (healthy()) return true
    await sleep(HEALTHY_POLL_MS)
  }
  return false
}

/** Wait until the machine is quiet, or `maxMs` has passed. Says whether it is quiet now. */
export async function waitQuiet(maxMs = QUIET_WAIT_MS, read = loadPerCore, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<boolean> {
  const until = Date.now() + maxMs
  while (isBusy(read())) {
    if (Date.now() >= until) return false
    await sleep(Math.min(QUIET_POLL_MS, Math.max(1, until - Date.now())))
  }
  return true
}
