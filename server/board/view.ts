// The board as the page draws it: every ticket that is not archived, with its running state.
// See #ui-board-columns and #pipe-builder-running.
import type { BoardState, BoardTicket } from "./fold";
import { isRunning } from "./running";
import { type SubtreeState, subtreeStates } from "./subtree-run";
import { COLUMNS, type Column } from "./ticket-moves";

export type BoardViewTicket = {
  id: string;
  title: string;
  column: Column;
  /** Why the ticket is in its column; empty when no move gave one. */
  reason: string;
  /** True only for a building ticket whose session started, has no end and has a live process. */
  running: boolean;
  /** On a done ticket whose latest held-out result has a red or not-run step; see #ui-board-columns. */
  heldOut?: {
    red: number;
    notRun: number;
    /** The follow-up ticket that names this ticket as its source, when the board holds one. */
    followUp?: string;
  };
};

export type BoardView = {
  columns: readonly Column[];
  tickets: BoardViewTicket[];
  /** One line above the columns for each subtree with tickets. See #ui-build-resume. */
  subtrees: SubtreeState[];
};

/** The tickets in rank order. Only a session that names the ticket makes it run. */
export function boardView(
  board: BoardState,
  alive?: (pid: number) => boolean,
  parentOf: (id: string) => string | undefined = () => undefined,
): BoardView {
  const sessions = Object.entries(board.sessions ?? {});
  const live = [...board.tickets.values()].filter((ticket) => !ticket.archived);
  const tickets = live
    .sort((a, b) => a.rank - b.rank)
    .map((ticket) => ({
      ...heldOutBadge(board, live, ticket),
      id: ticket.id,
      title: ticket.title,
      column: ticket.column,
      reason: ticket.reason,
      running:
        ticket.column === "building" &&
        sessions.some(
          ([id, session]) => session.ticket === ticket.id && isRunning(board, id, alive),
        ),
    }));
  return { columns: COLUMNS, tickets, subtrees: subtreeStates(board, parentOf, alive) };
}

/** The held-out badge of a done ticket: counts from its latest result, and its follow-up ticket. */
function heldOutBadge(
  board: BoardState,
  live: BoardTicket[],
  ticket: { id: string; column: Column },
): Pick<BoardViewTicket, "heldOut"> {
  if (ticket.column !== "done") return {};
  const latest = (board.heldOut ?? []).findLast((run) => run.ticket === ticket.id);
  if (!latest) return {};
  const red = latest.steps.filter((step) => step.result === "red").length;
  const notRun = latest.steps.filter((step) => step.result === "not-run").length;
  if (red === 0 && notRun === 0) return {};
  const followUp = live.find((other) => other.source === ticket.id)?.id;
  return { heldOut: { red, notRun, ...(followUp ? { followUp } : {}) } };
}
