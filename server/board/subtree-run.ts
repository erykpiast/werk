// The run state of one subtree as the map card and the board both show it: whether it has unfinished
// work, how its latest run stands, what blocks a start, and what a restart would end.
// See #ui-build-resume and #build-run-guard.
import { type BlockingRun, blockingRun } from "../pipeline/run-guard";
import type { BuildGate } from "../ticket/build-gate";
import type { BoardState, DigestSection } from "./fold";
import { type PlanCard, planCard, plannedSubtrees, subtreeOf } from "./plan-card";
import { processAlive } from "./running";

export { subtreeOf };

/** The columns whose tickets are unfinished work. */
export const UNFINISHED_COLUMNS = ["ready", "blocked", "building", "merging"];

export type SubtreeRun = {
  /** none: no run was started. running: its process is alive. stopped: it ended without finishing, or its process is gone. ended: it finished. */
  state: "none" | "running" | "stopped" | "ended";
  id?: string;
  /** Why a stopped run stopped. */
  reason?: string;
};

/** What a confirmed restart ends: each running build, each unfinished ticket, and the done ones it keeps. */
export type RestartPreview = {
  builds: { id: string; ticket: string }[];
  tickets: { id: string; title: string; column: string }[];
  done: number;
};

export type SubtreeState = {
  subtree: string;
  /** The subtree's plan card on the board. See #ui-board-plan. */
  plan: PlanCard;
  /** Tickets of the subtree that are not archived. */
  tickets: number;
  /** Tickets that are ready, blocked, building or merging. */
  unfinished: number;
  run: SubtreeRun;
  /** The digest of the latest run, once that run opened its gate. */
  digest?: { run: string; gate: string; sections: DigestSection[] };
  /** The run in progress on the subtree or an ancestor; both start actions stay disabled. */
  blocked?: Pick<BlockingRun, "run" | "subtree" | "same">;
  restart: RestartPreview;
  /** The Build gate of a decided card; only the subtree read adds it. See #ui-build-button. */
  build?: BuildGate;
};

/** The unfinished tickets, the live builds and the done count that a restart of the subtree touches. */
export function restartPreview(board: BoardState, subtree: string): RestartPreview {
  const prefix = `${subtree}/`;
  const mine = [...board.tickets.values()].filter((t) => t.id.startsWith(prefix));
  return {
    builds: Object.entries(board.builds ?? {})
      .filter(([, b]) => b.ended === undefined && b.ticket.startsWith(prefix))
      .map(([id, b]) => ({ id, ticket: b.ticket })),
    tickets: mine
      .filter((t) => !t.archived && UNFINISHED_COLUMNS.includes(t.column))
      .sort((a, b) => a.rank - b.rank)
      .map((t) => ({ id: t.id, title: t.title, column: t.column })),
    done: mine.filter((t) => t.column === "done").length,
  };
}

function runOf(board: BoardState, subtree: string, alive: (pid: number) => boolean) {
  const found = Object.entries(board.runs ?? {}).filter(([, r]) => r.subtree === subtree);
  const latest = found.at(-1);
  if (latest === undefined) return { run: { state: "none" } as SubtreeRun };
  const [id, run] = latest;
  if (run.ended === undefined) {
    return alive(run.pid)
      ? { id, run: { state: "running", id } as SubtreeRun }
      : {
          id,
          run: { state: "stopped", id, reason: "its process is gone with no end" } as SubtreeRun,
        };
  }
  if (run.ended === "finished") return { id, run: { state: "ended", id } as SubtreeRun };
  return { id, run: { state: "stopped", id, reason: run.reason ?? run.ended } as SubtreeRun };
}

export function subtreeState(
  board: BoardState,
  parentOf: (id: string) => string | undefined,
  subtree: string,
  alive: (pid: number) => boolean = processAlive,
): SubtreeState {
  const prefix = `${subtree}/`;
  const mine = [...board.tickets.values()].filter((t) => t.id.startsWith(prefix) && !t.archived);
  const { id, run } = runOf(board, subtree, alive);
  const gate = id === undefined ? undefined : board.gates?.findLast((g) => g.run === id);
  const block = blockingRun(board, parentOf, subtree, alive);
  return {
    subtree,
    plan: planCard(board, subtree, alive),
    tickets: mine.length,
    unfinished: mine.filter((t) => UNFINISHED_COLUMNS.includes(t.column)).length,
    run,
    ...(gate === undefined
      ? {}
      : { digest: { run: gate.run, gate: gate.gate, sections: gate.sections } }),
    ...(block === undefined
      ? {}
      : { blocked: { run: block.run, subtree: block.subtree, same: block.same } }),
    restart: restartPreview(board, subtree),
  };
}

/** One state for each planned subtree and each subtree with a ticket, in the order the subtrees were first planned. */
export function subtreeStates(
  board: BoardState,
  parentOf: (id: string) => string | undefined,
  alive: (pid: number) => boolean = processAlive,
): SubtreeState[] {
  return plannedSubtrees(board).map((subtree) => subtreeState(board, parentOf, subtree, alive));
}
