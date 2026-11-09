// How a ticket's held-out result gates a pass: which steps fail it, which leave the gate, and the text
// the next brief carries. See #val-heldout-own and #val-heldout-feedback. Pure.
import { failureText } from "./brief";
import type { StepEnd } from "./held-out";
import type { Step } from "./steps";

/** Why a step that was red on two passes in a row leaves the gate. */
export const LEFT_RED_TWICE = "it was red on two passes in a row";

export type GateVerdict = {
  /** The red steps that fail the pass. */
  failing: Step[];
  /** The steps that leave the gate for good, each with why. */
  leaving: { step: string; reason: string }[];
};

/**
 * The verdict on one held-out run. A step red now and red on the pass before leaves the gate, whatever
 * its output, and fails nothing. A step that ran green on the base commit too leaves the gate. A not-run
 * step fails nothing and stays.
 */
export function gateHeldOut(input: {
  steps: Step[];
  ends: StepEnd[];
  /** The ids of the steps that were red on the pass before. */
  redBefore: string[];
}): GateVerdict {
  const failing: Step[] = [];
  const leaving: GateVerdict["leaving"] = [];
  for (const end of input.ends) {
    if (end.left !== undefined) {
      leaving.push({ step: end.step, reason: end.left });
    } else if (end.result === "red") {
      if (input.redBefore.includes(end.step)) {
        leaving.push({ step: end.step, reason: LEFT_RED_TWICE });
      } else {
        const step = input.steps.find((candidate) => candidate.id === end.step);
        if (step) failing.push(step);
      }
    }
  }
  return { failing, leaving };
}

/** The failure the next builder pass gets: each failed step word for word, and no test code. */
export function heldOutFailureText(failing: Step[]): string {
  const body = failing.map((step) => `${step.id}:\n${step.text}`).join("\n\n");
  return failureText(
    "held-out steps failed on the candidate: a user does these things and the product does not do what the step says",
    body,
  );
}
