import { expect, test } from "bun:test";
import {
  budgetLines,
  budgetSettings,
  DEFAULT_BUDGET,
  median,
  standingOfCost,
  ticketTotals,
} from "./budget-line";

test("the median of an odd and an even list", () => {
  expect(median([])).toBe(0);
  expect(median([5, 1, 3])).toBe(3);
  expect(median([4, 1, 3, 2])).toBe(2.5);
});

test("with fewer than five green tickets the flag line is the early line", () => {
  const lines = budgetLines([1, 2, 3, 4]);
  expect(lines.median).toBeUndefined();
  expect(lines.flag).toBe(20);
  expect(lines.stop).toBeCloseTo(200 / 3);
});

test("with five green tickets the lines are multiples of their median", () => {
  const lines = budgetLines([1, 2, 10, 4, 3]);
  expect(lines).toEqual({ median: 3, flag: 9, stop: 30 });
});

test("settings come from the prefixed names and fall back on a bad value", () => {
  expect(budgetSettings({})).toEqual(DEFAULT_BUDGET);
  expect(
    budgetSettings({
      WERK_BUDGET_FLAG_MULTIPLE: "2",
      WERK_BUDGET_STOP_MULTIPLE: "x",
      WERK_BUDGET_EARLY_LINE: "5",
    }),
  ).toEqual({ softMultiple: 2, hardMultiple: 10, earlyLine: 5 });
  const lines = budgetLines([1, 1, 1, 1, 1], budgetSettings({ WERK_BUDGET_FLAG_MULTIPLE: "2" }));
  expect(lines.flag).toBe(2);
});

test("a total on a line is not over it", () => {
  const lines = { flag: 9, stop: 30 };
  expect(standingOfCost(9, lines)).toBe("within");
  expect(standingOfCost(9.01, lines)).toBe("flag");
  expect(standingOfCost(30.01, lines)).toBe("stop");
});

test("a ticket's total adds the steps of every build of it", () => {
  const totals = ticketTotals(
    [
      { run: "b1", cost: { usd: 1.5 } },
      { run: "b2", cost: { usd: 2 } },
      { run: "b3", cost: { usd: 4 } },
      { run: "plan", cost: { usd: 9 } },
      { run: "b1" },
    ],
    { b1: { ticket: "a/1" }, b2: { ticket: "a/1" }, b3: { ticket: "a/2" } },
  );
  expect(totals.get("a/1")).toBe(3.5);
  expect(totals.get("a/2")).toBe(4);
  expect(totals.has("plan")).toBe(false);
});
