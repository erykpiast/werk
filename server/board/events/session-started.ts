// The event that records a builder session's start. See #pipe-builder-running.
import type { BoardEventType } from "../fold";
import { registerBoardEventType } from "../fold";

export const sessionStarted: BoardEventType = {
  type: "session_started",
  check(board, event) {
    const { session, pid, log } = event;
    if (typeof session !== "string" || session === "") return "a session start needs a session id";
    if (!Number.isInteger(pid) || (pid as number) <= 0)
      return "a session start needs its process id";
    if (typeof log !== "string" || log === "") return "a session start needs its session log";
    if (board.sessions?.[session]) return `session ${session} already started`;
    return undefined;
  },
  apply(board, event) {
    board.sessions ??= {};
    board.sessions[event.session as string] = {
      pid: event.pid as number,
      log: event.log as string,
      ended: false,
    };
  },
};

registerBoardEventType(sessionStarted);
