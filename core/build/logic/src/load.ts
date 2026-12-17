/** The load of a machine per processor from which it counts as busy (#build-check-load-limit). */
export const BUSY_LOAD = 0.7

/** A check runs at most this many rounds, each as long as its time limit (#build-check-load-limit). */
export const CHECK_ROUNDS = 3

export const isBusy = (loadPerCpu: number): boolean => loadPerCpu >= BUSY_LOAD

/** Whether a check that has just reached the end of a round runs another one: the machine is busy and fewer than three rounds are behind it. */
export const anotherRound = (roundsDone: number, loadPerCpu: number): boolean => isBusy(loadPerCpu) && roundsDone < CHECK_ROUNDS

/** The per-test limit of a unit test run on a quiet machine, and the most that a busy machine gives (#build-test-limit-load). */
export const QUIET_TEST_LIMIT_MS = 15000
export const MAX_TEST_LIMIT_MS = 3 * QUIET_TEST_LIMIT_MS

/**
 * The per-test limit for a unit test run that starts at this load per processor: 15 s when the machine is quiet, else 15 s times one plus the load divided by
 * 0.7 rounded down, and at most 45 s (#build-test-limit-load).
 */
export function testLimitMs(loadPerCpu: number): number {
  if (!isBusy(loadPerCpu)) return QUIET_TEST_LIMIT_MS
  return Math.min(MAX_TEST_LIMIT_MS, QUIET_TEST_LIMIT_MS * (1 + Math.floor(loadPerCpu / BUSY_LOAD)))
}

/** How often a run that waits for a healthy machine looks again (#build-machine-healthy). */
export const HEALTH_CHECK_MS = 30000

/** Builds of one ticket that may end outside its code before the ticket is parked as stuck (#build-watchdog). */
export const OUTSIDE_LIMIT = 3

export interface MachineFacts {
  /** The one-minute load average. */
  load1: number
  cpus: number
  /** The user's processes, and the user's limit on them. A null limit is no limit. */
  processes: number
  processLimit: number | null
}

/** The share of the user's process limit from which a machine is no longer healthy. */
const PROCESS_SHARE = 0.8

/** A machine is healthy for a new build when its load is below its processor count and its processes below 80 percent of the limit (#build-machine-healthy). */
export function isHealthy(facts: MachineFacts): boolean {
  if (!(facts.load1 < facts.cpus)) return false
  return facts.processLimit === null || facts.processes < PROCESS_SHARE * facts.processLimit
}
