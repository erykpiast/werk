// The event that records one builder pass of a build: its number and the loop's own verdict.
// See #build-stateless and #build-ticket.
import { type BoardEventType, registerBoardEventType } from "../fold";

export const RESULTS = ["green", "red", "stopped"] as const;

/** What stopped a pass that no verdict ended. See #build-archive-ends. */
export const STOPPED_BY = ["archive"] as const;

export const passRecorded: BoardEventType = {
  type: "pass_recorded",
  check(board, event) {
    const { build, pass, result } = event;
    if (typeof build !== "string" || build === "") return "a pass names its build";
    const found = board.builds?.[build];
    if (!found) return `build ${build} has no start`;
    if (found.ended !== undefined) return `build ${build} already ended`;
    if (pass !== found.passes + 1) return `the next pass of build ${build} is ${found.passes + 1}`;
    if (typeof result !== "string" || !(RESULTS as readonly string[]).includes(result)) {
      return `a pass is ${RESULTS.join(", ")}`;
    }
    // A stopped pass is no failure: it names its cause, so it counts no retry.
    if (result === "stopped" && event.stoppedBy !== "archive") {
      return `a stopped pass names what stopped it: ${STOPPED_BY.join(", ")}`;
    }
    if (result !== "stopped" && event.stoppedBy !== undefined) {
      return "only a stopped pass names what stopped it";
    }
    return undefined;
  },
  apply(board, event) {
    const found = board.builds?.[event.build as string];
    if (found) found.passes = event.pass as number;
  },
};

registerBoardEventType(passRecorded);
