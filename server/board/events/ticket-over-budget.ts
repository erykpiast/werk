// The event that flags a ticket whose builds crossed the money line. See #build-budget-money.
// A ticket is flagged once: a second flag is refused, and the build goes on.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf, wordOf } from "../tickets";

const isMoney = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

export const ticketOverBudget: BoardEventType = {
  type: "ticket_over_budget",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (ticket.overBudget) return `ticket ${ticket.id} is already over budget`;
    if (wordOf(event, "build") === "") return "an over-budget flag names its build";
    if (!isMoney(event.spent)) return "an over-budget flag records the dollars spent";
    if (!isMoney(event.line)) return "an over-budget flag records the line in dollars";
    return undefined;
  },
  apply(board, event) {
    const ticket = board.tickets.get(event.id as string);
    if (!ticket) return;
    ticket.overBudget = {
      build: wordOf(event, "build"),
      spent: event.spent as number,
      line: event.line as number,
    };
  },
};

registerBoardEventType(ticketOverBudget);
