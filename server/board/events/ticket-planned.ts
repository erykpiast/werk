// The event that puts a ticket on the board, or replans it. See #pipe-board-log and #pipe-board-replan.
// A replan of a blocked or ready ticket replaces its title and blockers and keeps the rest.
import type { Event } from "../../map/fold";
import { type BoardEventType, registerBoardEventType } from "../fold";
import { isTicketId } from "../ticket-moves";

function blockersOf(event: Event): string[] | undefined {
  const value = event.blocked_by ?? [];
  if (!Array.isArray(value) || !value.every(isTicketId)) return undefined;
  return value;
}

export const ticketPlanned: BoardEventType = {
  type: "ticket_planned",
  check(board, event) {
    if (!isTicketId(event.id)) return "a ticket id is the subtree id, a slash and the number";
    if (typeof event.title !== "string" || event.title.trim() === "") {
      return "a ticket needs a title";
    }
    const blockers = blockersOf(event);
    if (blockers === undefined) return "blocked_by lists ticket ids";
    if (blockers.includes(event.id)) return "a ticket cannot block itself";
    const ticket = board.tickets.get(event.id);
    if (ticket && !["blocked", "ready"].includes(ticket.column)) {
      return `a ${ticket.column} ticket is not replanned`;
    }
    return undefined;
  },
  apply(board, event) {
    const id = event.id as string;
    const title = (event.title as string).trim();
    const blockedBy = blockersOf(event) as string[];
    const ticket = board.tickets.get(id);
    if (ticket) {
      ticket.title = title;
      ticket.blockedBy = blockedBy;
      return;
    }
    board.tickets.set(id, {
      id,
      title,
      blockedBy,
      column: "ready",
      reason: "",
      archived: false,
      rank: board.tickets.size,
    });
  },
};

registerBoardEventType(ticketPlanned);
