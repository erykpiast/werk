import { expect, test } from "bun:test";
import { boxState, layoutBoxes, wallText } from "./pass-boxes";
import type { PassStep } from "./pass-tabs";

const at = (second: number) => new Date(Date.UTC(2026, 10, 9, 10, 0, second)).toISOString();
const step = (
  name: string,
  from: number,
  to: number | undefined,
  result: string | undefined = "green",
): PassStep => ({
  stepId: `id-${name}`,
  step: name,
  startedAt: at(from),
  ...(to === undefined ? {} : { endedAt: at(to), wallMs: (to - from) * 1000 }),
  ...(result && to !== undefined ? { result } : {}),
});

const names = (columns: ReturnType<typeof layoutBoxes>) =>
  columns.map((column) => column.map((box) => box.name));

test("parallel checks share one column and the grader goes to their right", () => {
  const columns = layoutBoxes(
    [
      step("builder", 0, 10, "ok"),
      step("check lint", 11, 20),
      step("check test", 12, 25),
      step("grader", 26, 40, "ok"),
    ],
    [],
  );
  expect(names(columns)).toEqual([["builder"], ["check lint", "check test"], ["grader"]]);
});

test("a step that starts before the column's latest end joins it, even after a shorter one ended", () => {
  const columns = layoutBoxes(
    [step("a", 0, 10), step("b", 1, 2), step("c", 5, 6), step("d", 11, 12)],
    [],
  );
  expect(names(columns)).toEqual([["a", "b", "c"], ["d"]]);
});

test("a step still running holds its column open", () => {
  const columns = layoutBoxes([step("a", 0, undefined), step("b", 50, 60)], []);
  expect(names(columns)).toEqual([["a", "b"]]);
  expect(columns[0]?.[0]?.state).toBe("running");
});

test("a step with a wall time and no end time ends at its start plus the wall time", () => {
  const steps: PassStep[] = [
    { stepId: "a", step: "a", startedAt: at(0), wallMs: 5000, result: "green" },
    { stepId: "b", step: "b", startedAt: at(3), result: "green", wallMs: 1000 },
    { stepId: "c", step: "c", startedAt: at(9), result: "green", wallMs: 1000 },
  ];
  expect(names(layoutBoxes(steps, []))).toEqual([["a", "b"], ["c"]]);
});

test("a pass that stopped at lint draws the later steps of an earlier pass dashed", () => {
  const stopped = [step("builder", 0, 10, "ok"), step("check lint", 11, 20, "red")];
  const earlier = [
    step("builder", 0, 10, "ok"),
    step("check lint", 11, 20),
    step("check test", 21, 30),
    step("grader", 31, 40, "ok"),
    step("reviewer", 41, 50, "ok"),
  ];
  const columns = layoutBoxes(stopped, [earlier]);
  expect(names(columns)).toEqual([
    ["builder"],
    ["check lint"],
    ["check test"],
    ["grader"],
    ["reviewer"],
  ]);
  expect(columns.flat().map((b) => [b.name, b.dashed, b.state])).toEqual([
    ["builder", false, "passed"],
    ["check lint", false, "failed"],
    ["check test", true, "pending"],
    ["grader", true, "pending"],
    ["reviewer", true, "pending"],
  ]);
  expect(columns[2]?.[0]?.stepId).toBeUndefined();
});

test("an older pass adds only the steps that no newer pass had", () => {
  const columns = layoutBoxes(
    [step("builder", 0, 1, "ok")],
    [[step("builder", 0, 1, "ok"), step("check test", 2, 3)], [step("check lint", 2, 3)]],
  );
  expect(columns.flat().map((b) => [b.name, b.dashed])).toEqual([
    ["builder", false],
    ["check test", true],
    ["check lint", true],
  ]);
});

test("a pass with no step and no earlier pass has no boxes", () => {
  expect(layoutBoxes([], [])).toEqual([]);
});

test("a box carries its wall time only when the step has one", () => {
  const box = layoutBoxes([step("a", 0, 3)], [])[0]?.[0];
  expect(box?.wallMs).toBe(3000);
  const running = layoutBoxes([step("a", 0, undefined)], [])[0]?.[0];
  expect(running?.wallMs).toBeUndefined();
});

test("a step result maps to a state", () => {
  expect(["green", "ok", "red", "failed", "odd", undefined].map(boxState)).toEqual([
    "passed",
    "passed",
    "failed",
    "failed",
    "pending",
    "running",
  ]);
});

test("a wall time reads in milliseconds, seconds or minutes", () => {
  expect(wallText(undefined)).toBe("");
  expect(wallText(420)).toBe("420 ms");
  expect(wallText(2500)).toBe("2.5 s");
  expect(wallText(42_000)).toBe("42 s");
  expect(wallText(125_000)).toBe("2 min 5 s");
});
