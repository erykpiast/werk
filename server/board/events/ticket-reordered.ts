// The event that puts a ticket at a position among the tickets of its column. See #pipe-board-log.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf } from "../tickets";

export const ticketReordered: BoardEventType = {
  type: "ticket_reordered",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    const { position } = event;
    if (typeof position !== "number" || !Number.isInteger(position) || position < 0) {
      return "a position is a whole number from 0";
    }
    return undefined;
  },
  apply(board, event) {
    const ticket = board.tickets.get(event.id as string);
    if (!ticket) return;
    const column = [...board.tickets.values()]
      .filter((t) => t.column === ticket.column && t !== ticket)
      .sort((a, b) => a.rank - b.rank);
    column.splice(Math.min(event.position as number, column.length), 0, ticket);
    const ranks = column.map((t) => t.rank).sort((a, b) => a - b);
    for (const [index, t] of column.entries()) t.rank = ranks[index] as number;
  },
};

registerBoardEventType(ticketReordered);
