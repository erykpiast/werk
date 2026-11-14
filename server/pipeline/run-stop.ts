// Ends the live plan or run process of a subtree. See #ui-board-plan and #build-merge.
// The process catches the signal and records its own stopped end; this module only finds it and signals it.
import type { BoardState } from "../board/fold";
import { processAlive } from "../board/running";

/** The reason both a plan end and a run end carry when a person stops the process. */
export const STOPPED_BY_PERSON = "stopped by a person";

/** Sends a signal to a whole process group. A test swaps it for a stand-in. */
export type GroupSignal = (pid: number, signal: NodeJS.Signals) => void;

const realSignal: GroupSignal = (pid, signal) => process.kill(-pid, signal);

let signalGroup: GroupSignal = realSignal;

/** Swaps the signal sender; a test passes its own and calls this again with no argument to restore. */
export function setGroupSignal(next?: GroupSignal): void {
  signalGroup = next ?? realSignal;
}

/** The process id of the subtree's live plan, or else of its live run; undefined when none lives. */
export function liveProcess(
  board: BoardState,
  subtree: string,
  alive: (pid: number) => boolean = processAlive,
): number | undefined {
  const plan = Object.values(board.plans ?? {}).findLast((p) => p.subtree === subtree);
  if (plan !== undefined && plan.ended === undefined && alive(plan.pid)) return plan.pid;
  const run = Object.values(board.runs ?? {}).findLast((r) => r.subtree === subtree);
  if (run !== undefined && run.ended === undefined && alive(run.pid)) return run.pid;
  return undefined;
}

/** Ends the process group of the subtree's live process. Resolves to the refusal text when none lives. */
export function stopSubtree(
  board: BoardState,
  subtree: string,
  alive: (pid: number) => boolean = processAlive,
): string | undefined {
  const pid = liveProcess(board, subtree, alive);
  if (pid === undefined) return `${subtree} has no plan or run process to stop`;
  signalGroup(pid, "SIGTERM");
  return undefined;
}
