// The board as the page draws it: every ticket that is not archived, with its running state.
// See #ui-board-columns and #pipe-builder-running.
import type { BoardState } from "./fold";
import { isRunning } from "./running";
import { COLUMNS, type Column } from "./ticket-moves";

export type BoardViewTicket = {
  id: string;
  title: string;
  column: Column;
  /** Why the ticket is in its column; empty when no move gave one. */
  reason: string;
  /** True only for a building ticket whose session started, has no end and has a live process. */
  running: boolean;
};

export type BoardView = {
  columns: readonly Column[];
  tickets: BoardViewTicket[];
};

/** The tickets in rank order. Only a session that names the ticket makes it run. */
export function boardView(board: BoardState, alive?: (pid: number) => boolean): BoardView {
  const sessions = Object.entries(board.sessions ?? {});
  const tickets = [...board.tickets.values()]
    .filter((ticket) => !ticket.archived)
    .sort((a, b) => a.rank - b.rank)
    .map((ticket) => ({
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
  return { columns: COLUMNS, tickets };
}
