import { expect, test } from "bun:test";
import { budgetReason, budgetSpent, parseBudget, spentOnFinished } from "./run-budget";

test("only the steps of finished builds count", () => {
  const steps = [
    { run: "a", cost: { usd: 1.5 } },
    { run: "a", cost: { usd: 0.5 } },
    { run: "b", cost: { usd: 9 } },
    { run: "a" },
  ];
  expect(spentOnFinished(steps, new Set(["a"]))).toBe(2);
});
test("a budget is spent only when the cost is over it", () => {
  expect(budgetSpent(2, 1)).toBe(true);
  expect(budgetSpent(1, 1)).toBe(false);
  expect(budgetSpent(1000, undefined)).toBe(false);
});
test("the reason names the budget", () => {
  expect(budgetReason(2, 1)).toStartWith("budget:");
});
test("the budget flag takes a number of dollars and nothing else", () => {
  expect(parseBudget("2.5")).toBe(2.5);
  expect(parseBudget("0")).toBe(0);
  expect(parseBudget("")).toBeUndefined();
  expect(parseBudget("abc")).toBeUndefined();
  expect(parseBudget("-1")).toBeUndefined();
});
