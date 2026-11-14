// The event that undoes one archive: the ticket is back in the column it kept. See #pipe-ticket-moves.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf } from "../tickets";

export const ticketRestored: BoardEventType = {
  type: "ticket_restored",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (!ticket.archived) return `ticket ${ticket.id} is not archived`;
    return undefined;
  },
  apply(board, event) {
    const ticket = board.tickets.get(event.id as string);
    if (!ticket) return;
    ticket.archived = false;
    delete ticket.archive;
  },
};

registerBoardEventType(ticketRestored);
