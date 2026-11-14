// The event that records the end of a build and why it ended. See #build-column-live and #build-died.
import { type BoardEventType, registerBoardEventType } from "../fold";

export const END_RESULTS = ["green", "capped", "broken", "archived", "died", "question"] as const;

export const buildEnded: BoardEventType = {
  type: "build_ended",
  check(board, event) {
    const { build, result, reason } = event;
    if (typeof build !== "string" || build === "") return "a build end names its build";
    const found = board.builds?.[build];
    if (!found) return `build ${build} has no start`;
    if (found.ended !== undefined) return `build ${build} already ended`;
    if (typeof result !== "string" || !(END_RESULTS as readonly string[]).includes(result)) {
      return `a build ends ${END_RESULTS.join(", ")}`;
    }
    if (typeof reason !== "string" || reason.trim() === "") return "a build end needs a reason";
    return undefined;
  },
  apply(board, event) {
    const found = board.builds?.[event.build as string];
    if (!found) return;
    found.ended = event.result as string;
    found.reason = event.reason as string;
    if (typeof event.at === "string") found.endedAt = event.at;
  },
};

registerBoardEventType(buildEnded);
