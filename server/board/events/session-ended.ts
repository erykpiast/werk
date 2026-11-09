// The event that records a builder session's end. See #pipe-builder-running.
import type { BoardEventType } from "../fold";
import { registerBoardEventType } from "../fold";

export const sessionEnded: BoardEventType = {
  type: "session_ended",
  check(board, event) {
    const { session } = event;
    if (typeof session !== "string" || session === "") return "a session end needs a session id";
    const started = board.sessions?.[session];
    if (!started) return `session ${session} has no start`;
    if (started.ended) return `session ${session} already ended`;
    return undefined;
  },
  apply(board, event) {
    const started = board.sessions?.[event.session as string];
    if (started) started.ended = true;
  },
};

registerBoardEventType(sessionEnded);
