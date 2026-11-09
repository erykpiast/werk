// The board as the page draws it: every ticket that is not archived, with its running state.
// See #ui-board-columns and #pipe-builder-running.

import { countedPasses, ticketPasses } from "../pipeline/cap-counter";
import { isCounted } from "../pipeline/failure-class";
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
  /** Every pass of the ticket across its builds, with the class of a red one. See #build-failure-record. */
  passes: BoardViewPass[];
  /** Passes that cost the cap since the last full reset by a person. See #build-retry-cap. */
  counted: number;
  /** The retry cap of the ticket's latest build. */
  cap: number;
};

export type BoardViewPass = {
  build: string;
  pass: number;
  result: string;
  class?: string;
  /** True for a red pass that costs nothing: the pipeline view draws it grey. */
  free: boolean;
};

const DEFAULT_CAP = 5;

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
    .map((ticket) => {
      const { records, resetAfter } = ticketPasses(
        board.passLog ?? [],
        ticket.id,
        ticket.capResetAt ?? 0,
      );
      const builds = Object.values(board.builds ?? {}).filter((b) => b.ticket === ticket.id);
      return {
        id: ticket.id,
        title: ticket.title,
        column: ticket.column,
        reason: ticket.reason,
        running:
          ticket.column === "building" &&
          sessions.some(
            ([id, session]) => session.ticket === ticket.id && isRunning(board, id, alive),
          ),
        passes: (board.passLog ?? [])
          .filter((p) => p.ticket === ticket.id)
          .map((p) => ({
            build: p.build,
            pass: p.pass,
            result: p.result,
            ...(p.class === undefined ? {} : { class: p.class }),
            free: p.result === "red" && !isCounted(p.class),
          })),
        counted: countedPasses(records.slice(resetAfter)).length,
        cap: builds[builds.length - 1]?.cap ?? DEFAULT_CAP,
      };
    });
  return { columns: COLUMNS, tickets };
}
