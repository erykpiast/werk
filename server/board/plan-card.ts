// The plan card of each subtree, folded from the board log. See #ui-board-plan.
// A pure fold: creating, building, final check, done or stopped, from the plan, the tickets and the run.
import type { BoardPlan, BoardState } from "./fold";
import { processAlive } from "./running";

export type PlanCardState = "creating" | "building" | "final check" | "done" | "stopped";

export type PlanCard = {
  subtree: string;
  state: PlanCardState;
  /** The id of the latest plan of the subtree; absent when tickets are on the board with no plan record. */
  plan?: string;
  /** The step a creating plan has reached. */
  step?: string;
  /** Why a stopped plan stopped. */
  reason?: string;
  /** Tickets of the subtree that are not archived. */
  tickets: number;
};

/** The subtree a ticket id belongs to: the id up to its last slash. */
export function subtreeOf(ticketId: string): string {
  return ticketId.slice(0, Math.max(0, ticketId.lastIndexOf("/")));
}

/** The subtrees in the order they were first planned; subtrees with tickets and no plan follow. */
export function plannedSubtrees(board: BoardState): string[] {
  const subtrees = new Set<string>();
  for (const plan of Object.values(board.plans ?? {})) subtrees.add(plan.subtree);
  for (const id of board.tickets.keys()) subtrees.add(subtreeOf(id));
  return [...subtrees];
}

/** The plan card of one subtree. */
export function planCard(
  board: BoardState,
  subtree: string,
  alive: (pid: number) => boolean = processAlive,
): PlanCard {
  const prefix = `${subtree}/`;
  const tickets = [...board.tickets.values()].filter((t) => t.id.startsWith(prefix) && !t.archived);
  const found = Object.entries(board.plans ?? {}).findLast(([, p]) => p.subtree === subtree);
  const plan: BoardPlan | undefined = found?.[1];
  const base = { subtree, ...(found ? { plan: found[0] } : {}), tickets: tickets.length };
  const stopped = (reason: string): PlanCard => ({ ...base, state: "stopped", reason });

  const runs = Object.entries(board.runs ?? {});
  const run = runs.findLast(([, r]) => r.subtree === subtree)?.[1];
  // A run started after a plan that did not end ok shows the run, not the plan.
  const subtreeRuns = runs.filter(([, r]) => r.subtree === subtree).length;
  const superseded = plan !== undefined && subtreeRuns > plan.runsBefore;

  if (plan !== undefined && plan.ended === undefined) {
    return alive(plan.pid)
      ? { ...base, state: "creating", ...(plan.step ? { step: plan.step } : {}) }
      : stopped("its process is gone with no end");
  }
  if (plan !== undefined && plan.ended !== "ok" && !superseded) {
    return stopped(plan.reason ?? plan.ended ?? "the plan did not end ok");
  }
  if (run !== undefined) {
    if (run.ended !== undefined && run.ended !== "finished") {
      return stopped(run.reason ?? run.ended);
    }
    if (run.ended === undefined && !alive(run.pid)) {
      return stopped("its process is gone with no end");
    }
  }
  if (tickets.some((t) => t.column !== "done")) return { ...base, state: "building" };
  if (tickets.length === 0) return { ...base, state: "building" };
  return { ...base, state: run?.ended === "finished" ? "done" : "final check" };
}

/** One plan card for each subtree, in the order the subtrees were first planned. */
export function planCards(
  board: BoardState,
  alive: (pid: number) => boolean = processAlive,
): PlanCard[] {
  return plannedSubtrees(board).map((subtree) => planCard(board, subtree, alive));
}
