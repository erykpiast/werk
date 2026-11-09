// Reads a red check of the candidate against the same check on the base commit. See #build-baseline.
// Pure: a wrong answer here quietly passes a ticket that made a test red.

import { namesResourceError } from "./failure-class";
import { redTestsOf } from "./fingerprint";

/** The red tests of a check's output, once each. */
export const testsOf = (output: string): string[] => [...new Set(redTestsOf(output))].sort();

/** Why a red check is not compared with the base, or undefined when it is. */
export function notComparable(output: string): string | undefined {
  if (namesResourceError(output)) return "the output shows an exhausted machine";
  if (testsOf(output).length === 0) return "the output names no red test";
  return undefined;
}

export type BaseResult = { result: "green" | "red"; output: string };

export type Comparison =
  /** Every red test of the candidate is red on the base too: the check counts as green. */
  | { kind: "masked"; tests: string[] }
  /** Some red test of the candidate is not red on the base: the check stays red. */
  | { kind: "red"; baseRed: string[] };

/** Compares the red tests of the candidate's output with the red tests of the base's check. */
export function compareToBase(candidateOutput: string, base: BaseResult): Comparison {
  const candidate = testsOf(candidateOutput);
  const baseRed = base.result === "red" ? testsOf(base.output) : [];
  const onBase = new Set(baseRed);
  const masked = candidate.length > 0 && candidate.every((test) => onBase.has(test));
  return masked ? { kind: "masked", tests: candidate } : { kind: "red", baseRed };
}
