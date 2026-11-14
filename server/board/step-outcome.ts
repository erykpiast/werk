// What a judge's step shows in a pass: a grader or reviewer session ends "ok" even when its verdict
// fails the pass, so the box reads the verdict from the pass record. See #ui-board-pipeline and #ms-fail.
// Pure: a step name and a pass record in, a result with its gate and cause out.
import type { BoardGrade, BoardPass } from "./fold";

/** The record facts a judge's verdict is read from. */
export type JudgeRecord = Pick<BoardPass, "gate" | "class"> & {
  grade?: BoardGrade;
  review?: { findings: { severity: string }[] };
};

/** The severities that fail a pass; every other finding is advice. See #pipe-review-severity. */
const BLOCKING = ["CRITICAL", "HIGH"];

/** A gate in words, such as `check test` or `grader on card-id`. */
export function gateText(gate: NonNullable<BoardPass["gate"]>): string {
  switch (gate.kind) {
    case "check":
      return `check ${gate.name}`;
    case "grader":
      return `grader on ${gate.card}`;
    case "review":
      return `review ${gate.area}, ${gate.severity}`;
    default:
      return gate.kind;
  }
}

export type JudgeOutcome = { result: "red" | "green"; gate?: string; cause?: string };

/** The verdict of a grader or reviewer step; undefined for any other step or a pass that kept no verdict. */
export function judgeOutcome(
  step: string,
  record: JudgeRecord | undefined,
): JudgeOutcome | undefined {
  if (record === undefined) return undefined;
  const kind = step === "grader" ? "grader" : step === "reviewer" ? "review" : undefined;
  if (kind === undefined) return undefined;
  const failed =
    kind === "grader"
      ? record.grade?.lines.some((line) => !line.pass)
      : record.review?.findings.some((f) => BLOCKING.includes(f.severity));
  if (failed === undefined) return undefined;
  if (!failed) return { result: "green" };
  return {
    result: "red",
    ...(record.gate?.kind === kind ? { gate: gateText(record.gate) } : {}),
    ...(record.class ? { cause: record.class } : {}),
  };
}
