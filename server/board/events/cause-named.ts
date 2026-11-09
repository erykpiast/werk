// The event that records the cause a builder names for the last failure of its build.
// See #build-dispute and #build-missing-decision.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf, wordOf } from "../tickets";

export const NAMED_CAUSES = ["false finding", "spec gap"] as const;

export const causeNamed: BoardEventType = {
  type: "cause_named",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (wordOf(event, "build") === "") return "a named cause names its build";
    if (!(NAMED_CAUSES as readonly string[]).includes(wordOf(event, "cause"))) {
      return `a named cause is ${NAMED_CAUSES.join(" or ")}`;
    }
    if (wordOf(event, "reason") === "") return "a named cause needs its reason";
    const { lines } = event;
    if (
      lines !== undefined &&
      !(Array.isArray(lines) && lines.every((l) => typeof l === "string"))
    ) {
      return "the lines of a named cause are a list of line ids";
    }
    return undefined;
  },
  apply(board, event) {
    board.causes ??= [];
    board.causes.push({
      ticket: event.id as string,
      build: wordOf(event, "build"),
      cause: wordOf(event, "cause"),
      reason: wordOf(event, "reason"),
      lines: (event.lines as string[] | undefined) ?? [],
    });
  },
};

registerBoardEventType(causeNamed);
