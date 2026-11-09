// The event of the cited-card watch: a cited card changed, so the open ticket goes to blocked.
// See #plan-ticket-watch and #plan-ticket-watch-seen.
// The event names each changed card and its kind of change, the reason, and the decision log the
// watch read. The mark stays until a replan writes the ticket against the new versions.
import type { Event } from "../../map/fold";
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf, wordOf } from "../tickets";

function changedOf(event: Event): Record<string, string> | undefined {
  const value = event.changed;
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const item of value) {
    if (typeof item !== "object" || item === null) return undefined;
    const { card, kind } = item as { card?: unknown; kind?: unknown };
    if (typeof card !== "string" || card === "" || typeof kind !== "string" || kind === "") {
      return undefined;
    }
    out[card] = kind;
  }
  return out;
}

function seenOk(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const { log, events, cards } = value as Record<string, unknown>;
  return (
    typeof log === "string" &&
    log !== "" &&
    Number.isInteger(events) &&
    (events as number) >= 0 &&
    Number.isInteger(cards) &&
    (cards as number) >= 0
  );
}

export const ticketMarked: BoardEventType = {
  type: "ticket_marked",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (!["blocked", "ready"].includes(ticket.column)) {
      return `a ${ticket.column} ticket is not marked: only a ready or blocked ticket is`;
    }
    if (ticket.archived) return `ticket ${ticket.id} is archived: restore it first`;
    if (changedOf(event) === undefined) return "a mark names each changed card and its kind";
    if (wordOf(event, "reason") === "") return "a mark needs a reason";
    if (!seenOk(event.seen)) {
      return "a mark records the decision log path, its event count and its card count";
    }
    return undefined;
  },
  apply(board, event) {
    const ticket = board.tickets.get(event.id as string);
    if (!ticket) return;
    ticket.column = "blocked";
    ticket.reason = wordOf(event, "reason");
    ticket.marked = changedOf(event) as Record<string, string>;
  },
};

registerBoardEventType(ticketMarked);
