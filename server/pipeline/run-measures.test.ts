import { expect, test } from "bun:test";
import {
  arbiterCounts,
  type MeasureStep,
  mainLineCounts,
  measureLines,
  measuresOf,
  moneyCounts,
  passesTrend,
} from "./run-measures";

const arb = (run: string, startCause?: string): MeasureStep => ({
  run,
  stepId: `a-${Math.random()}`,
  step: "arbiter",
  ...(startCause ? { startCause } : {}),
});
const base = (commit: string, check: string, result: string, cause?: string): MeasureStep => ({
  run: `main-${commit}`,
  stepId: `main-${check}`,
  step: `main-line check ${check}`,
  result,
  ...(cause ? { cause } : {}),
});
const heldOut = (commit: string, id: string, result: string): MeasureStep => ({
  run: `main-${commit}`,
  stepId: `main-${commit}-heldout-x-${id}`,
  step: "check e2e",
  result,
});

const zero = {
  arbiter: { gap: 0, dispute: 0 },
  mainLine: { base: { red: 0, total: 0 }, heldOut: { red: 0, total: 0 } },
  money: { over: 0, green: 0 },
  trend: passesTrend([]),
};

test("arbiter starts count by cause, only for the given builds", () => {
  const steps = [arb("b1", "gap"), arb("b1", "dispute"), arb("b2", "gap"), arb("b1")];
  expect(arbiterCounts(steps)).toEqual({ gap: 2, dispute: 1 });
  expect(arbiterCounts(steps, new Set(["b1"]))).toEqual({ gap: 1, dispute: 1 });
  expect(arbiterCounts([{ run: "b1", stepId: "x", step: "builder" }])).toEqual({
    gap: 0,
    dispute: 0,
  });
});

test("a run with no start prints zero for each cause", () => {
  expect(measureLines(zero)[0]).toBe("arbiter: 0 starts (gap 0, dispute 0)");
  expect(measureLines(zero)[1]).toBe("main line red: 0 of 0 checks (base 0 of 0, held-out 0 of 0)");
  expect(measureLines(zero)[2]).toBe("over the money line: 0 tickets, 0 went green");
});

test("a red base check counts once, beside the total of main-line checks", () => {
  const steps = [
    base("c1", "test", "red"),
    base("c1", "test", "red"),
    heldOut("c2", "s1", "green"),
    { run: "b1", stepId: "s", step: "check test", result: "red" },
  ];
  const counts = mainLineCounts(steps);
  expect(counts).toEqual({ base: { red: 1, total: 1 }, heldOut: { red: 0, total: 1 } });
  expect(measureLines({ ...zero, mainLine: counts })[1]).toBe(
    "main line red: 1 of 2 checks (base 1 of 1, held-out 0 of 1)",
  );
});

test("a held-out red counts by where it was seen, and a check that could not run is never red", () => {
  const counts = mainLineCounts([
    heldOut("c2", "s1", "red"),
    base("c1", "lint", "red", "infra"),
    { run: "main-c1", stepId: "main-open", step: "main-line check open" },
  ]);
  expect(counts).toEqual({ base: { red: 0, total: 1 }, heldOut: { red: 1, total: 1 } });
});

test("tickets over the money line count with how many went green", () => {
  expect(
    moneyCounts([
      { overBudget: {}, column: "done" },
      { overBudget: {}, column: "blocked" },
      { column: "done" },
    ]),
  ).toEqual({ over: 2, green: 1 });
});

const twenty = (first: number, last: number) =>
  Array.from({ length: 20 }, (_, i) => ({ passes: i < 10 ? first : last, stories: 1 }));

test("twenty finished tickets whose last ten took twice the passes per story flag the rise", () => {
  const trend = passesTrend(twenty(1, 2));
  expect(trend).toEqual({ finished: 20, base: 1, latest: 2, flagged: true });
  const line = measureLines({ ...zero, trend })[3];
  expect(line).toContain("median 2 over the last 10 against 1 over the first 10 (+100%)");
  expect(line).toContain("a rise of 20% or more");
});

test("a rise under 20%, a fall and too few tickets flag nothing", () => {
  expect(passesTrend(twenty(5, 5.9)).flagged).toBe(false);
  expect(passesTrend(twenty(5, 6)).flagged).toBe(true);
  const fall = passesTrend(twenty(2, 1));
  expect(fall.flagged).toBe(false);
  expect(measureLines({ ...zero, trend: fall })[3]).toContain("(-50%)");
  const few = passesTrend(twenty(1, 2).slice(0, 19));
  expect(few).toEqual({ finished: 19, flagged: false });
  expect(measureLines({ ...zero, trend: few })[3]).toContain("19 finished tickets, 20 needed");
});

test("a ticket with no story counts as one story, and a story count divides the passes", () => {
  const tickets = [
    ...Array.from({ length: 10 }, () => ({ passes: 4, stories: 2 })),
    ...Array.from({ length: 10 }, () => ({ passes: 2, stories: 0 })),
  ];
  expect(passesTrend(tickets)).toMatchObject({ base: 2, latest: 2, flagged: false });
});

test("a base of zero passes flags nothing and prints no percent", () => {
  const trend = passesTrend(twenty(0, 3));
  expect(trend.flagged).toBe(false);
  expect(measureLines({ ...zero, trend })[3]).not.toContain("%)");
});

test("the measures fold the board and the pipeline logs, scoped to the builds of a run", () => {
  const ticket = (id: string, column: string, overBudget?: { build: string }) =>
    [id, { id, column, archived: false, ...(overBudget ? { overBudget } : {}) }] as const;
  const board = {
    tickets: new Map([
      ticket("app/1", "done", { build: "b1" }),
      ticket("app/2", "blocked", { build: "b1" }),
      ticket("app/3", "done", { build: "old" }),
    ]),
    passLog: [{ ticket: "app/1" }, { ticket: "app/1" }, { ticket: "app/3" }],
  } as unknown as Parameters<typeof measuresOf>[0]["board"];
  const steps = [arb("b1", "gap"), arb("old", "dispute")];
  const run = measuresOf({ board, steps, stories: () => 1, builds: new Set(["b1"]) });
  expect(run.arbiter).toEqual({ gap: 1, dispute: 0 });
  expect(run.money).toEqual({ over: 2, green: 1 });
  expect(run.trend.finished).toBe(2);
  const all = measuresOf({ board, steps, stories: () => 1 });
  expect(all.arbiter).toEqual({ gap: 1, dispute: 1 });
  expect(all.money.over).toBe(3);
});
