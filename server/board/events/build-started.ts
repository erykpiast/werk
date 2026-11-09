// The event that records the start of one build of a ticket. See #build-ticket, #pipe-stamp and
// #build-died: a build that ended died starts again under the same build id.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf } from "../tickets";

export const buildStarted: BoardEventType = {
  type: "build_started",
  check(board, event) {
    const { build, pid, cap, stamp } = event;
    if (typeof build !== "string" || build === "") return "a build start needs a build id";
    const earlier = board.builds?.[build];
    if (earlier && earlier.ended !== "died") return `build ${build} already started`;
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (earlier && event.id !== earlier.ticket)
      return `build ${build} is a build of ${earlier.ticket}`;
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
    const earlier = board.builds[event.build as string];
    board.builds[event.build as string] = {
      ticket: event.id as string,
      pid: event.pid as number,
      // A restart after a death keeps the cap the build started with and the passes already recorded.
      cap: earlier?.cap ?? (event.cap as number),
      passes: earlier?.passes ?? 0,
      ...(earlier?.grade ? { grade: earlier.grade } : {}),
    };
  },
};

registerBoardEventType(buildStarted);
