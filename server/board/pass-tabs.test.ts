import { expect, test } from "bun:test";
import { defaultTab, foldPasses, type PassFacts } from "./pass-tabs";

const step = (
  run: string,
  stepId: string,
  startedAt: string,
  more: Partial<PassFacts["steps"][number]> = {},
) => ({ run, stepId, step: "builder", startedAt, ...more });

const facts = (more: Partial<PassFacts> = {}): PassFacts => ({
  builds: [
    { id: "b1", passes: 2, ended: "green" },
    { id: "b2", passes: 1 },
  ],
  records: [
    { build: "b1", pass: 1, result: "red" },
    { build: "b1", pass: 2, result: "green" },
    { build: "b2", pass: 1, result: "green" },
  ],
  steps: [],
  building: false,
  ...more,
});

test("passes of two builds are one row, oldest first, with state from the record", () => {
  const tabs = foldPasses(facts());
  expect(tabs.map((t) => [t.label, t.state])).toEqual([
    ["1 - 1", "failed"],
    ["1 - 2", "passed"],
    ["2 - 1", "passed"],
  ]);
  expect(defaultTab(tabs)).toBe("2 - 1");
});

test("the running pass has no record yet and is selected first", () => {
  const tabs = foldPasses(
    facts({
      builds: [{ id: "b1", passes: 1 }],
      records: [{ build: "b1", pass: 1, result: "red" }],
      building: true,
    }),
  );
  expect(tabs.map((t) => [t.label, t.state])).toEqual([
    ["1 - 1", "failed"],
    ["1 - 2", "running"],
  ]);
  expect(defaultTab(tabs)).toBe("1 - 2");
});

test("a stopped pass is grey, and no builds give no tabs", () => {
  const tabs = foldPasses(
    facts({
      builds: [{ id: "b1", passes: 1 }],
      records: [{ build: "b1", pass: 1, result: "stopped" }],
    }),
  );
  expect(tabs[0]?.state).toBe("pending");
  expect(foldPasses(facts({ builds: [], records: [] }))).toEqual([]);
  expect(defaultTab([])).toBeUndefined();
});

test("a step with no pass number lands by its step id, else by its time window", () => {
  const tabs = foldPasses(
    facts({
      steps: [
        step("b1", "b1-p1-builder", "2026-01-01T00:00:00Z", { pass: 1 }),
        step("b1", "b1-p2-test", "2026-01-01T00:10:00Z"),
        step("b1", "x-p2-late", "2026-01-01T00:11:00Z", { step: "grader" }),
        step("b1", "odd", "2026-01-01T00:05:00Z", { step: "grader" }),
        step("other", "o-p1-test", "2026-01-01T00:00:00Z"),
      ],
    }),
  );
  const names = (label: string) => tabs.find((t) => t.label === label)?.steps.map((s) => s.step);
  expect(tabs.find((t) => t.label === "1 - 1")?.steps.map((s) => s.step)).toEqual([
    "builder",
    "grader",
  ]);
  expect(tabs.find((t) => t.label === "1 - 2")?.steps.map((s) => s.step)).toEqual([
    "builder",
    "grader",
  ]);
  expect(names("2 - 1")).toEqual([]);
});

test("a step that precedes every started pass goes into the first pass", () => {
  const tabs = foldPasses(
    facts({
      steps: [
        step("b1", "b1-p2-builder", "2026-01-01T00:10:00Z", { pass: 2 }),
        step("b1", "early", "2026-01-01T00:00:00Z"),
      ],
    }),
  );
  expect(tabs.find((t) => t.label === "1 - 1")?.steps).toHaveLength(1);
});

test("a tab keeps each step's id, end, gate and cause, and its build's id", () => {
  const tabs = foldPasses(
    facts({
      builds: [{ id: "b1", passes: 1 }],
      records: [{ build: "b1", pass: 1, result: "red" }],
      steps: [
        step("b1", "b1-p1-test", "2026-11-09T10:00:00.000Z", {
          pass: 1,
          step: "check test",
          endedAt: "2026-11-09T10:00:05.000Z",
          result: "red",
          gate: "test",
          cause: "code",
          wallMs: 5000,
        }),
      ],
    }),
  );
  expect(tabs[0]?.run).toBe("b1");
  expect(tabs[0]?.steps).toEqual([
    {
      stepId: "b1-p1-test",
      step: "check test",
      startedAt: "2026-11-09T10:00:00.000Z",
      endedAt: "2026-11-09T10:00:05.000Z",
      result: "red",
      gate: "test",
      cause: "code",
      wallMs: 5000,
    },
  ]);
});

test("a grader step reads its verdict from the pass record", () => {
  const tabs = foldPasses(
    facts({
      builds: [{ id: "b1", passes: 1 }],
      records: [
        {
          build: "b1",
          pass: 1,
          result: "red",
          gate: { kind: "grader", card: "c" },
          class: "judge",
          grade: {
            lines: [{ id: "c", label: "c", score: 1, gap: "no", pass: false }],
            missing: [],
            advice: [],
          },
        },
      ],
      steps: [
        step("b1", "g1", "2026-11-09T10:00:00.000Z", { pass: 1, step: "grader", result: "ok" }),
      ],
    }),
  );
  expect(tabs[0]?.steps[0]).toMatchObject({
    result: "red",
    gate: "grader on c",
    cause: "judge",
  });
});
