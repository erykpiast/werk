// The event that archives a ticket. The ticket keeps its column and reason. See #pipe-ticket-moves.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { canArchive } from "../ticket-moves";
import { ticketOf, wordOf } from "../tickets";

export const ticketArchived: BoardEventType = {
  type: "ticket_archived",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (ticket.archived) return `ticket ${ticket.id} is already archived`;
    if (!canArchive(ticket.column)) {
      return `a ${ticket.column} ticket cannot be archived: only a ready, blocked or building ticket can`;
    }
    return undefined;
  },
  apply(board, event) {
    const ticket = board.tickets.get(event.id as string);
    if (!ticket) return;
    ticket.archived = true;
    ticket.archive = { actor: wordOf(event, "actor"), reason: wordOf(event, "reason") };
  },
};

registerBoardEventType(ticketArchived);
