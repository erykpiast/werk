// Turns the checked tickets of a subtree's folder into the board events that place them.
// See #plan-ticket-checks, #pipe-board-replan and #pipe-ticket-moves.
import type { BoardState } from "../board/fold";
import { WAITS_PREFIX } from "../board/ticket-reasons";
import type { Event } from "../map/fold";
import type { Failure } from "./failure";
import { listOf, numbersOf, type Ticket, ticketNumber } from "./parse";

export type PlaceInput = {
  subtree: string;
  /** Every ticket file of the folder. */
  tickets: Ticket[];
  /** The tickets that passed their own checks. */
  passed: Ticket[];
  /** The failures of the own checks. */
  own: Failure[];
  /** The failures of the set checks. */
  set: Failure[];
  board: BoardState;
  /** The version of a card in the decision log. */
  version: (card: string) => number;
  actor?: string;
  /** The id of the plan that places the tickets; each planned ticket records it. */
  plan?: string;
};

export type Placement = {
  events: Event[];
  /** One line per ticket that is placed, replanned, left alone or kept off the board. */
  report: string[];
};

/** The ticket id of a ticket file or a blocker number. */
const idOf = (subtree: string, n: number) => `${subtree}/${n}`;

/** The reason that the blocked_by failures give a ticket, or undefined when none names it. */
function failureReason(set: Failure[], name: string): string | undefined {
  const reasons = set
    .filter((f) => f.check === "blocked-by" && f.ticket.split(", ").includes(name))
    .map((f) => `${f.check}: ${f.field}: ${f.detail}`);
  return reasons.length === 0 ? undefined : reasons.join("; ");
}

export function placeEvents(input: PlaceInput): Placement {
  const { subtree, board, actor, plan } = input;
  const events: Event[] = [];
  const moves: Event[] = [];
  const report: string[] = [];
  const off = new Set(input.own.map((f) => f.ticket));
  for (const name of [...off].sort()) report.push(`off the board: ${name} fails its own checks`);

  for (const t of input.passed) {
    const n = ticketNumber(t.name);
    if (n === undefined) {
      report.push(`off the board: ${t.name} has no number in its file name`);
      continue;
    }
    const id = idOf(subtree, n);
    const blockers = [...new Set(numbersOf(t.header.blocked_by) ?? [])]
      .filter((b) => b !== n)
      .map((b) => idOf(subtree, b));
    const cards: Record<string, number> = {};
    for (const card of listOf(t.header.cites)) cards[card] = input.version(card);
    const existing = board.tickets.get(id);
    if (existing && !["blocked", "ready"].includes(existing.column)) {
      report.push(`left ${id} as it is: ${existing.column}`);
      continue;
    }
    events.push({
      type: "ticket_planned",
      id,
      title: t.header.title ?? "",
      blocked_by: blockers,
      cards,
      ...(plan === undefined ? {} : { plan }),
    });
    const failed = failureReason(input.set, t.name);
    const open = blockers.filter((b) => board.tickets.get(b)?.column !== "done");
    const waits = existing || open.length === 0 ? undefined : `${WAITS_PREFIX} ${open.join(", ")}`;
    const reason = failed ?? waits;
    if (reason !== undefined && existing?.column !== "blocked") {
      moves.push({ type: "ticket_moved", id, to: "blocked", reason, actor });
    }
    const verb = existing ? "replanned" : "placed";
    const column = reason === undefined ? (existing?.column ?? "ready") : "blocked";
    report.push(`${verb} ${id} in ${column}${reason === undefined ? "" : `: ${reason}`}`);
  }
  return { events: [...events, ...moves], report };
}
