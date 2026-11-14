// The run guard: one check that every start, resume, restart and place calls. See #build-run-guard.
// A run is in progress while its start has no end and its process is alive.
import type { BoardState } from "../board/fold";
import { processAlive } from "../board/running";

/** The subtree itself, then each ancestor up the refines chain; a loop in the parents stops the walk. */
function chain(parentOf: (id: string) => string | undefined, subtree: string): string[] {
  const seen = [subtree];
  for (let at = parentOf(subtree); at !== undefined && !seen.includes(at); at = parentOf(at)) {
    seen.push(at);
  }
  return seen;
}

/** The run in progress that blocks a start on the subtree: on the subtree itself or on an ancestor. */
export type BlockingRun = { run: string; subtree: string; pid: number; same: boolean };

/** The blocking run, or undefined when no run is in progress on the subtree or on an ancestor. */
export function blockingRun(
  board: BoardState,
  parentOf: (id: string) => string | undefined,
  subtree: string,
  alive: (pid: number) => boolean = processAlive,
): BlockingRun | undefined {
  const covered = chain(parentOf, subtree);
  for (const [run, found] of Object.entries(board.runs ?? {})) {
    if (found.ended !== undefined || !covered.includes(found.subtree)) continue;
    if (!alive(found.pid)) continue;
    return { run, subtree: found.subtree, pid: found.pid, same: found.subtree === subtree };
  }
  // A plan whose agents still work holds its subtree as a run does: its process may start the run next.
  for (const [plan, found] of Object.entries(board.plans ?? {})) {
    if (found.ended !== undefined || !covered.includes(found.subtree)) continue;
    if (!alive(found.pid)) continue;
    return { run: plan, subtree: found.subtree, pid: found.pid, same: found.subtree === subtree };
  }
  return undefined;
}

/**
 * The refusal that names the blocking run, or undefined when no run is in progress on the subtree
 * or on an ancestor. A run on a descendant never blocks.
 */
export function runGuard(
  board: BoardState,
  parentOf: (id: string) => string | undefined,
  subtree: string,
  alive: (pid: number) => boolean = processAlive,
): string | undefined {
  const found = blockingRun(board, parentOf, subtree, alive);
  if (found === undefined) return undefined;
  const where = found.same ? "the same subtree" : `the ancestor ${found.subtree}`;
  return `a run is in progress on ${where}: run ${found.run} on ${found.subtree}, process ${found.pid}; wait for it to end, or stop that process`;
}
