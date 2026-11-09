// The event that records how a run of the merge loop ended. See #build-merge and #build-run-digest.
import { type BoardEventType, registerBoardEventType } from "../fold";

/** finished: nothing more could build or merge. stopped: a signal. failed: the loop broke or the checkout blocked a merge. */
export const RUN_ENDS = ["finished", "stopped", "failed"] as const;

export const runEnded: BoardEventType = {
  type: "run_ended",
  check(board, event) {
    const { run, how, reason } = event;
    if (typeof run !== "string" || run === "") return "a run end names its run";
    const found = board.runs?.[run];
    if (!found) return `run ${run} has no start`;
    if (found.ended !== undefined) return `run ${run} already ended`;
    if (typeof how !== "string" || !(RUN_ENDS as readonly string[]).includes(how)) {
      return `a run ends ${RUN_ENDS.join(", ")}`;
    }
    if (typeof reason !== "string" || reason.trim() === "") return "a run end needs a reason";
    return undefined;
  },
  apply(board, event) {
    const found = board.runs?.[event.run as string];
    if (found) {
      found.ended = event.how as string;
      found.reason = event.reason as string;
    }
  },
};

registerBoardEventType(runEnded);
