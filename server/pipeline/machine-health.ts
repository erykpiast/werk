// Whether the machine is healthy enough to build again. See #build-watchdog.
// Pure: the loop reads the facts and this module judges them.

/** How often the merge loop checks a machine that was not healthy, in milliseconds. */
export const HEALTH_POLL_MS = 30_000;

/** The user's processes must stay below this share of the process limit. */
export const PROCESS_SHARE = 0.8;

export type MachineFacts = {
  /** The load average of the last minute. */
  load1: number;
  /** The number of processors. */
  cpus: number;
  /** The number of processes the user runs. */
  processes: number;
  /** The limit on the user's processes; absent when there is none. */
  processLimit?: number;
};

/** A machine is healthy when its one-minute load is below the processor count and its processes are below 80 percent of the limit. */
export function isHealthy(facts: MachineFacts): boolean {
  if (!(facts.load1 < facts.cpus)) return false;
  if (facts.processLimit === undefined) return true;
  return facts.processes < facts.processLimit * PROCESS_SHARE;
}
