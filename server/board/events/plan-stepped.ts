// The event that records the step a running plan has reached. See #ui-board-plan.
import { type BoardEventType, registerBoardEventType } from "../fold";

/** The steps of a plan, in order: the spec writer, the ticket writer and the placing of the tickets. */
export const PLAN_STEPS = ["spec writer", "ticket writer", "placing the tickets"] as const;

export const planStepped: BoardEventType = {
  type: "plan_stepped",
  check(board, event) {
    const { plan, step } = event;
    if (typeof plan !== "string" || plan === "") return "a plan step names its plan";
    const found = board.plans?.[plan];
    if (!found) return `plan ${plan} has no start`;
    if (found.ended !== undefined) return `plan ${plan} already ended`;
    if (typeof step !== "string" || !(PLAN_STEPS as readonly string[]).includes(step)) {
      return `a plan step is ${PLAN_STEPS.join(", ")}`;
    }
    return undefined;
  },
  apply(board, event) {
    const found = board.plans?.[event.plan as string];
    if (found) found.step = event.step as string;
  },
};

registerBoardEventType(planStepped);
