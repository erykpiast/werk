// The event that puts a ticket on the board, or replans it. See #pipe-board-log and #pipe-board-replan.
// A replan of a blocked or ready ticket replaces its title, blockers and card versions and keeps the rest.
import type { Event } from "../../map/fold";
import { type BoardEventType, registerBoardEventType } from "../fold";
import { isTicketId } from "../ticket-moves";

function blockersOf(event: Event): string[] | undefined {
  const value = event.blocked_by ?? [];
  if (!Array.isArray(value) || !value.every(isTicketId)) return undefined;
  return value;
}

/** The version of each card the ticket cites, by card id; undefined when the field is malformed. */
function cardsOf(event: Event): Record<string, number> | undefined {
  const value = event.cards ?? {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (!entries.every(([, v]) => Number.isInteger(v) && (v as number) >= 0)) return undefined;
  return Object.fromEntries(entries) as Record<string, number>;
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
    if (event.source !== undefined && !isTicketId(event.source)) {
      return "source is the id of the ticket that the follow-up comes from";
    }
    if (event.plan !== undefined && (typeof event.plan !== "string" || event.plan === "")) {
      return "plan is the id of the plan that placed the ticket";
    }
    if (cardsOf(event) === undefined) return "cards maps each cited card id to its version";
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
    const cards = cardsOf(event) as Record<string, number>;
    const ticket = board.tickets.get(id);
    if (ticket) {
      ticket.title = title;
      ticket.blockedBy = blockedBy;
      ticket.cards = cards;
      if (typeof event.plan === "string") ticket.plan = event.plan;
      delete ticket.marked;
      return;
    }
    board.tickets.set(id, {
      id,
      title,
      blockedBy,
      cards,
      ...(typeof event.plan === "string" ? { plan: event.plan } : {}),
      ...(typeof event.source === "string" ? { source: event.source } : {}),
      ...(typeof event.at === "string" ? { since: event.at } : {}),
      column: "ready",
      reason: "",
      archived: false,
      rank: board.tickets.size,
    });
  },
};

registerBoardEventType(ticketPlanned);
