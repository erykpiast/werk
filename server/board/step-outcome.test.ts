import { expect, test } from "bun:test";
import { gateText, judgeOutcome } from "./step-outcome";

const line = (pass: boolean) => ({ id: "x", label: "x", score: pass ? 4 : 2, gap: "", pass });
const grade = (...passes: boolean[]) => ({ lines: passes.map(line), missing: [], advice: [] });

test("each gate reads as words", () => {
  expect(gateText({ kind: "check", name: "test" })).toBe("check test");
  expect(gateText({ kind: "grader", card: "ui-board-pipeline" })).toBe(
    "grader on ui-board-pipeline",
  );
  expect(gateText({ kind: "review", area: "tests", severity: "HIGH" })).toBe("review tests, HIGH");
  expect(gateText({ kind: "merge" })).toBe("merge");
});

test("a grader step is red when a line failed, with the pass's gate and cause", () => {
  expect(
    judgeOutcome("grader", {
      grade: grade(true, false),
      gate: { kind: "grader", card: "c" },
      class: "judge",
    }),
  ).toEqual({ result: "red", gate: "grader on c", cause: "judge" });
});

test("a grader step is green when every line passed", () => {
  expect(judgeOutcome("grader", { grade: grade(true, true) })).toEqual({ result: "green" });
});

test("a reviewer step is red only for a CRITICAL or HIGH finding", () => {
  expect(judgeOutcome("reviewer", { review: { findings: [{ severity: "LOW" }] } })).toEqual({
    result: "green",
  });
  expect(
    judgeOutcome("reviewer", {
      review: { findings: [{ severity: "HIGH" }] },
      gate: { kind: "check", name: "other" },
      class: "judge",
    }),
  ).toEqual({ result: "red", cause: "judge" });
});

test("no record, another step or a pass that kept no verdict gives no outcome", () => {
  expect(judgeOutcome("grader", undefined)).toBeUndefined();
  expect(judgeOutcome("builder", { grade: grade(false) })).toBeUndefined();
  expect(judgeOutcome("grader", {})).toBeUndefined();
  expect(judgeOutcome("reviewer", {})).toBeUndefined();
});
