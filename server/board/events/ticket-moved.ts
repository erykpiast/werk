// The event that moves a ticket to another column. See #pipe-ticket-moves.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { isColumn, moveRule, needsReason } from "../ticket-moves";
import { openBlockers, ticketOf, wordOf } from "../tickets";

export const ticketMoved: BoardEventType = {
  type: "ticket_moved",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (!isColumn(event.to)) return "a move names the column it goes to";
    const rule = moveRule(ticket.column, event.to);
    if (rule !== undefined) return rule;
    if (ticket.archived) return `ticket ${ticket.id} is archived: restore it first`;
    if (ticket.marked && event.to === "ready") {
      return `ticket ${ticket.id} is marked: a plan must change or keep it against the new versions`;
    }
    if (needsReason(ticket.column, event.to) && wordOf(event, "reason") === "") {
      return `a move from ${ticket.column} to ${event.to} needs a reason`;
    }
    if (event.to === "building") {
      const open = openBlockers(board, ticket);
      if (open.length > 0) return `ticket ${ticket.id} has open blockers: ${open.join(", ")}`;
    }
    return undefined;
  },
  apply(board, event) {
    const ticket = board.tickets.get(event.id as string);
    if (!ticket) return;
    ticket.column = event.to as typeof ticket.column;
    ticket.reason = wordOf(event, "reason");
    if (typeof event.at === "string") ticket.since = event.at;
    else delete ticket.since;
    // A person's move to ready or building gives the ticket the full cap again; the spent passes stay.
    // A move that a loop or a merged blocker makes names no person, so it keeps them. See #build-retry-cap.
    if (event.actor === "you" && (event.to === "ready" || event.to === "building")) {
      ticket.capResetAt = board.passLog?.length ?? 0;
    }
  },
};

registerBoardEventType(ticketMoved);
