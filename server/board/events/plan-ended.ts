// The event that records how a plan ended, with the reason. See #ui-board-plan.
import { type BoardEventType, registerBoardEventType } from "../fold";

/** ok: the tickets are placed and every check passed. failed: a check failed. stopped: the plan could not go on. */
export const PLAN_ENDS = ["ok", "failed", "stopped"] as const;

export const planEnded: BoardEventType = {
  type: "plan_ended",
  check(board, event) {
    const { plan, how, reason } = event;
    if (typeof plan !== "string" || plan === "") return "a plan end names its plan";
    const found = board.plans?.[plan];
    if (!found) return `plan ${plan} has no start`;
    if (found.ended !== undefined) return `plan ${plan} already ended`;
    if (typeof how !== "string" || !(PLAN_ENDS as readonly string[]).includes(how)) {
      return `a plan ends ${PLAN_ENDS.join(", ")}`;
    }
    if (typeof reason !== "string" || reason.trim() === "") return "a plan end needs a reason";
    return undefined;
  },
  apply(board, event) {
    const found = board.plans?.[event.plan as string];
    if (found) {
      found.ended = event.how as string;
      found.reason = event.reason as string;
      delete found.step;
    }
  },
};

registerBoardEventType(planEnded);
