// The event that records the arbiter's ruling on one grade line the builder disputed.
// See #build-dispute. A ruling is no card: it judges one finding, not a choice of behaviour.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf, wordOf } from "../tickets";

export const RULINGS = ["waive", "uphold"] as const;

export const rulingRecorded: BoardEventType = {
  type: "ruling_recorded",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (wordOf(event, "build") === "") return "a ruling names its build";
    if (wordOf(event, "line") === "") return "a ruling names the grade line it judges";
    if (!(RULINGS as readonly string[]).includes(wordOf(event, "ruling"))) {
      return `a ruling is ${RULINGS.join(" or ")}`;
    }
    if (wordOf(event, "reason") === "") return "a ruling needs its reason";
    return undefined;
  },
  apply(board, event) {
    board.rulings ??= [];
    board.rulings.push({
      ticket: event.id as string,
      build: wordOf(event, "build"),
      line: wordOf(event, "line"),
      ruling: wordOf(event, "ruling") as "waive" | "uphold",
      reason: wordOf(event, "reason"),
    });
  },
};

registerBoardEventType(rulingRecorded);
