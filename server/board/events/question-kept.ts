// The event that keeps a question no option could answer, for the digest. See #build-arbiter.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf, wordOf } from "../tickets";

export const questionKept: BoardEventType = {
  type: "question_kept",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (wordOf(event, "build") === "") return "a kept question names its build";
    if (wordOf(event, "question") === "") return "a kept question needs its question";
    if (wordOf(event, "reason") === "") return "a kept question needs the reason it has no answer";
    const { options } = event;
    if (!Array.isArray(options)) return "a kept question lists its options";
    for (const option of options) {
      if (typeof (option as { label?: unknown } | null)?.label !== "string") {
        return "every option has a label";
      }
    }
    return undefined;
  },
  apply(board, event) {
    board.questions ??= [];
    board.questions.push({
      ticket: event.id as string,
      build: wordOf(event, "build"),
      question: wordOf(event, "question"),
      options: event.options as { label: string; why?: string }[],
      reason: wordOf(event, "reason"),
    });
  },
};

registerBoardEventType(questionKept);
