// The event that records one builder decision on the board. See #build-agent-decisions and
// #build-decision-card. The ticket is named by `id`, as in every ticket event.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf } from "../tickets";

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

export const decisionRecorded: BoardEventType = {
  type: "decision_recorded",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    for (const field of ["question", "rule", "why", "review", "refines"] as const) {
      if (!isText(event[field])) return `a decision needs its ${field}`;
    }
    const { options, chosen, basis } = event;
    if (!Array.isArray(options) || options.length === 0) return "a decision lists its options";
    for (const option of options) {
      const { label, why } = (option ?? {}) as { label?: unknown; why?: unknown };
      if (!isText(label)) return "every option has a label";
      if (why !== undefined && typeof why !== "string") return "an option's reason is text";
    }
    if (
      !Number.isInteger(chosen) ||
      (chosen as number) < 0 ||
      (chosen as number) >= options.length
    ) {
      return "the chosen option is a place in the list of options";
    }
    if (options.length === 1 && !isText(event.unchallenged)) {
      return "a decision with one option states that no other option was weighed";
    }
    if (event.unchallenged !== undefined && !isText(event.unchallenged)) {
      return "the unchallenged statement is text";
    }
    if (!Array.isArray(basis)) return "a decision lists its basis";
    for (const line of basis) {
      const { card, why } = (line ?? {}) as { card?: unknown; why?: unknown };
      if (!isText(card) || !isText(why)) return "every basis line names a card and what it takes";
    }
    return undefined;
  },
  apply(board, event) {
    board.decisions ??= [];
    const ticket = event.id as string;
    const n = board.decisions.filter((d) => d.ticket === ticket).length + 1;
    board.decisions.push({
      id: `${ticket} d${n}`,
      ticket,
      build: typeof event.build === "string" ? event.build : undefined,
      question: event.question as string,
      options: event.options as { label: string; why?: string }[],
      chosen: event.chosen as number,
      rule: event.rule as string,
      why: event.why as string,
      review: event.review as string,
      refines: event.refines as string,
      basis: event.basis as { card: string; why: string }[],
      ...(isText(event.unchallenged) ? { unchallenged: event.unchallenged } : {}),
    });
  },
};

registerBoardEventType(decisionRecorded);
