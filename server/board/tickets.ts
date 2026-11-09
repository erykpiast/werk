// Reads of the folded tickets that several event types share. See #pipe-ticket-moves.
import type { Event } from "../map/fold";
import type { BoardState, BoardTicket } from "./fold";

/** The ticket an event names, or the rule that no such ticket is on the board. */
export function ticketOf(board: BoardState, event: Event): BoardTicket | string {
  const id = event.id;
  if (typeof id !== "string") return "an event names a ticket by id";
  return board.tickets.get(id) ?? `no ticket ${id} is on the board`;
}

/** The blockers of a ticket that are not done. A blocker missing from the board counts as open. */
export function openBlockers(board: BoardState, ticket: BoardTicket): string[] {
  return ticket.blockedBy.filter((id) => board.tickets.get(id)?.column !== "done");
}

/** The text of an optional field: a string, trimmed. */
export function wordOf(event: Event, field: string): string {
  const value = event[field];
  return typeof value === "string" ? value.trim() : "";
}
