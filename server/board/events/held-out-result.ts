// The event that records one held-out run on a candidate, with every step's state.
// See #val-heldout-own.
import { type BoardEventType, type BoardHeldOut, registerBoardEventType } from "../fold";
import { ticketOf, wordOf } from "../tickets";

const RESULTS = ["green", "red", "not-run"];

export const heldOutResult: BoardEventType = {
  type: "held_out_result",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    const build = wordOf(event, "build");
    if (build === "") return "a held-out result names its build";
    if (!board.builds?.[build]) return `build ${build} has no start`;
    if (!Number.isInteger(event.pass) || (event.pass as number) < 1) {
      return "a held-out result names the pass it ran on";
    }
    if (!Array.isArray(event.steps)) return "a held-out result lists its steps";
    for (const item of event.steps) {
      const step = item as Record<string, unknown> | null;
      if (typeof step?.step !== "string" || step.step === "") return "every step has an id";
      if (typeof step.result !== "string" || !RESULTS.includes(step.result)) {
        return `a step is ${RESULTS.join(", ")}`;
      }
    }
    return undefined;
  },
  apply(board, event) {
    board.heldOut ??= [];
    board.heldOut.push({
      ticket: event.id as string,
      build: wordOf(event, "build"),
      pass: event.pass as number,
      steps: event.steps as BoardHeldOut["steps"],
      ...(typeof event.at === "string" ? { at: event.at } : {}),
    });
  },
};

registerBoardEventType(heldOutResult);
