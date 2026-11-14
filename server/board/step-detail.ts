// What a click on one box shows below the boxes: a check's failed tests and output, the grade lines with
// score and comment, the review findings with severity, and for a red box its gate and cause.
// See #ui-board-pipeline and #ms-fail. Pure: the step, its pass record and its detail text in, the detail out.
import { redTestsOf } from "../pipeline/fingerprint";
import type { BoardFinding, BoardGradeLine } from "./fold";
import { boxState } from "./pass-boxes";
import { type JudgeRecord, judgeOutcome } from "./step-outcome";

export type StepDetail = {
  step: string;
  state: ReturnType<typeof boxState>;
  gate?: string;
  cause?: string;
  /** A check's red tests, read from its detail file. */
  failedTests?: string[];
  /** The end of a check's output. */
  output?: string;
  grade?: { lines: BoardGradeLine[]; missing: string[] };
  review?: { findings: BoardFinding[] };
};

/** The output shown for a check is cut to its end, where the failure is. */
export const OUTPUT_LIMIT = 6000;

export function stepDetail(input: {
  step: { step: string; result?: string; gate?: string; cause?: string };
  record?: JudgeRecord & { review?: { findings: BoardFinding[] } };
  /** The text of the step's detail file; absent when the step has none. */
  output?: string;
}): StepDetail {
  const { step, record, output } = input;
  const judged = judgeOutcome(step.step, record);
  const result = judged?.result ?? step.result;
  const gate = step.gate ?? judged?.gate;
  const cause = step.cause ?? judged?.cause;
  const red = boxState(result) === "failed";
  const tests = output === undefined ? [] : redTestsOf(output);
  return {
    step: step.step,
    state: boxState(result),
    ...(red && gate ? { gate } : {}),
    ...(red && cause ? { cause } : {}),
    ...(tests.length > 0 ? { failedTests: tests } : {}),
    ...(output === undefined || output === ""
      ? {}
      : { output: output.length > OUTPUT_LIMIT ? output.slice(-OUTPUT_LIMIT) : output }),
    ...(step.step === "grader" && record?.grade
      ? { grade: { lines: record.grade.lines, missing: record.grade.missing } }
      : {}),
    ...(step.step === "reviewer" && record?.review ? { review: record.review } : {}),
  };
}
