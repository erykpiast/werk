import { expect, test } from "bun:test";
import { OUTPUT_LIMIT, stepDetail } from "./step-detail";

const OUTPUT = `(pass) a [1ms]
(fail) the ticket read shows the brief [3.20ms]
(fail) another test
1 pass
2 fail`;

test("a red check shows its failed tests, its output, its gate and its cause", () => {
  const detail = stepDetail({
    step: { step: "check test", result: "red", gate: "test", cause: "code" },
    output: OUTPUT,
  });
  expect(detail).toEqual({
    step: "check test",
    state: "failed",
    gate: "test",
    cause: "code",
    failedTests: ["the ticket read shows the brief", "another test"],
    output: OUTPUT,
  });
});

test("a green check shows no gate, no cause and no failed tests", () => {
  const detail = stepDetail({
    step: { step: "check lint", result: "green", gate: "lint", cause: "flaky" },
    output: "ok",
  });
  expect(detail).toEqual({ step: "check lint", state: "passed", output: "ok" });
});

test("a long output is cut to its end, and an empty one is left out", () => {
  const long = `${"x".repeat(OUTPUT_LIMIT)}END`;
  const cut = stepDetail({ step: { step: "check test", result: "green" }, output: long });
  expect(cut.output?.length).toBe(OUTPUT_LIMIT);
  expect(cut.output?.endsWith("END")).toBe(true);
  expect(stepDetail({ step: { step: "check test" }, output: "" }).output).toBeUndefined();
});

test("the grader box shows each line's score and comment, with the gate from the pass", () => {
  const lines = [
    { id: "c1", label: "card one", score: 2, gap: "does the wrong thing", pass: false },
    { id: "c2", label: "card two", score: 5, gap: "", pass: true },
  ];
  const detail = stepDetail({
    step: { step: "grader", result: "ok" },
    record: {
      grade: { lines, missing: ["c3"], advice: [] },
      gate: { kind: "grader", card: "c1" },
      class: "judge",
    },
  });
  expect(detail.state).toBe("failed");
  expect(detail.gate).toBe("grader on c1");
  expect(detail.cause).toBe("judge");
  expect(detail.grade).toEqual({ lines, missing: ["c3"] });
});

test("the review box shows the findings with severity", () => {
  const findings = [
    { area: "tests", severity: "HIGH", file: "a.ts", line: 3, impact: "i", fix: "f" },
  ];
  const detail = stepDetail({
    step: { step: "reviewer", result: "ok" },
    record: { review: { findings } },
  });
  expect(detail.review).toEqual({ findings });
  expect(detail.state).toBe("failed");
});

test("a grader step with no kept grade shows its own result", () => {
  const detail = stepDetail({ step: { step: "grader", result: "ok" } });
  expect(detail).toEqual({ step: "grader", state: "passed" });
});
