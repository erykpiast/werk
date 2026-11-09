// The event that records the start of one build of a ticket. See #build-ticket and #pipe-stamp.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf } from "../tickets";

export const buildStarted: BoardEventType = {
  type: "build_started",
  check(board, event) {
    const { build, pid, cap, stamp } = event;
    if (typeof build !== "string" || build === "") return "a build start needs a build id";
    if (board.builds?.[build]) return `build ${build} already started`;
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (!Number.isInteger(pid) || (pid as number) <= 0) return "a build start needs its process id";
    if (!Number.isInteger(cap) || (cap as number) < 1)
      return "a build start needs a retry cap of 1 or more";
    const commit = (stamp as { commit?: unknown } | null | undefined)?.commit;
    if (typeof commit !== "string" || commit === "")
      return "a build start needs the pipeline stamp";
    return undefined;
  },
  apply(board, event) {
    board.builds ??= {};
    board.builds[event.build as string] = {
      ticket: event.id as string,
      pid: event.pid as number,
      cap: event.cap as number,
      passes: 0,
    };
  },
};

registerBoardEventType(buildStarted);
