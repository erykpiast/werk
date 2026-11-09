// The event that records the project's target repository. See #build-target.
import { isAbsolute } from "node:path";
import type { BoardEventType } from "../fold";
import { registerBoardEventType } from "../fold";

export const targetSet: BoardEventType = {
  type: "target_set",
  check(_board, event) {
    const { path } = event;
    if (typeof path !== "string" || path === "") return "a target needs a path";
    if (!isAbsolute(path)) return "a target path is absolute";
    return undefined;
  },
  apply(board, event) {
    board.target = event.path as string;
  },
};

registerBoardEventType(targetSet);
