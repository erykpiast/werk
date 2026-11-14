// The board as the page draws it: every ticket, an archived one in the column it kept, with its running state.
// See #ui-board-columns and #pipe-builder-running.
import { countedPasses, ticketPasses } from "../pipeline/cap-counter";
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
  /** True only for a building ticket whose session started, has no end and has a tracked process. */
  running: boolean;
  /** True for an archived ticket, which stays in its kept column until a restore. See #pipe-ticket-moves. */
  archived: boolean;
  /** The reason given when the ticket was archived; absent unless it is archived. The card shows it on hover. */
  archiveNote?: string;
  /** The id of the plan that placed the ticket; the ticket links to that plan's card. See #ui-board-ticket. */
  plan?: string;
  /** Counted failed passes of the ticket, across its builds. See #build-retry-cap. */
  retries: number;
  /** Blockers that are not done yet, or not on the board. */
  blockers: number;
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
  /** The plan card above the columns for each planned subtree, with its run controls. See #ui-board-plan and #ui-build-resume. */
  subtrees: SubtreeState[];
};

/** The tickets in rank order. Only a session that names the ticket makes it run. */
export function boardView(
  board: BoardState,
  alive?: (pid: number) => boolean,
  parentOf: (id: string) => string | undefined = () => undefined,
): BoardView {
  const sessions = Object.entries(board.sessions ?? {});
  const tracked = [...board.tickets.values()];
  const tickets = tracked
    .sort((a, b) => a.rank - b.rank)
    .map((ticket) => ({
      ...heldOutBadge(board, tracked, ticket),
      id: ticket.id,
      title: ticket.title,
      column: ticket.column,
      reason: ticket.reason,
      archived: ticket.archived,
      ...(ticket.archived && ticket.archive?.reason ? { archiveNote: ticket.archive.reason } : {}),
      ...(ticket.plan ? { plan: ticket.plan } : {}),
      retries: retriesOf(board, ticket),
      blockers: ticket.blockedBy.filter((id) => board.tickets.get(id)?.column !== "done").length,
      running:
        !ticket.archived &&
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
  tracked: BoardTicket[],
  ticket: { id: string; column: Column },
): Pick<BoardViewTicket, "heldOut"> {
  if (ticket.column !== "done") return {};
  const latest = (board.heldOut ?? []).findLast((run) => run.ticket === ticket.id);
  if (!latest) return {};
  const red = latest.steps.filter((step) => step.result === "red").length;
  const notRun = latest.steps.filter((step) => step.result === "not-run").length;
  if (red === 0 && notRun === 0) return {};
  const followUp = tracked.find((other) => other.source === ticket.id)?.id;
  return { heldOut: { red, notRun, ...(followUp ? { followUp } : {}) } };
}

/** The counted failed passes since the ticket's last cap reset. */
function retriesOf(board: BoardState, ticket: BoardTicket): number {
  const { records, resetAfter } = ticketPasses(board.passLog ?? [], ticket.id, ticket.capResetAt);
  return countedPasses(records.slice(resetAfter)).length;
}
