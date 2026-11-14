// The event that records the start of a plan of a subtree. See #ui-board-plan and #pipe-board-log.
// The plan id is the run id that the plan's pipeline steps share. A second plan of the same subtree
// starts the same plan again: it clears the step and the end of the earlier one.
import { type BoardEventType, registerBoardEventType } from "../fold";

export const planStarted: BoardEventType = {
  type: "plan_started",
  check(_board, event) {
    const { plan, subtree, pid, stamp } = event;
    if (typeof plan !== "string" || plan === "") return "a plan start needs a plan id";
    if (typeof subtree !== "string" || subtree === "") return "a plan start names its subtree";
    if (!Number.isInteger(pid) || (pid as number) <= 0) return "a plan start needs its process id";
    const commit = (stamp as { commit?: unknown } | null | undefined)?.commit;
    if (typeof commit !== "string" || commit === "") return "a plan start needs the pipeline stamp";
    return undefined;
  },
  apply(board, event) {
    board.plans ??= {};
    const subtree = event.subtree as string;
    board.plans[event.plan as string] = {
      subtree,
      pid: event.pid as number,
      // Only runs of this subtree count: a run elsewhere never replaces this plan.
      runsBefore: Object.values(board.runs ?? {}).filter((r) => r.subtree === subtree).length,
    };
  },
};

registerBoardEventType(planStarted);
