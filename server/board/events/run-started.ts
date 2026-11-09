// The event that records the start of a run of the merge loop. See #build-merge and #pipe-stamp.
// The process id names the process that holds the run until its end.
import { type BoardEventType, registerBoardEventType } from "../fold";

export const runStarted: BoardEventType = {
  type: "run_started",
  check(board, event) {
    const { run, subtree, pid, stamp } = event;
    if (typeof run !== "string" || run === "") return "a run start needs a run id";
    if (board.runs?.[run]) return `run ${run} already started`;
    if (typeof subtree !== "string" || subtree === "") return "a run start names its subtree";
    if (!Number.isInteger(pid) || (pid as number) <= 0) return "a run start needs its process id";
    const commit = (stamp as { commit?: unknown } | null | undefined)?.commit;
    if (typeof commit !== "string" || commit === "") return "a run start needs the pipeline stamp";
    return undefined;
  },
  apply(board, event) {
    board.runs ??= {};
    board.runs[event.run as string] = {
      subtree: event.subtree as string,
      pid: event.pid as number,
    };
  },
};

registerBoardEventType(runStarted);
