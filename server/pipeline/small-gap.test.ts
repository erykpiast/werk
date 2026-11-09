import { expect, test } from "bun:test";
import type { PassRecord } from "./cap-counter";
import type { GradedLine } from "./grade";
import { cardOfLine, failsOnlySmall, isSmallGap, usesUpCap } from "./small-gap";

const line = (over: Partial<GradedLine>): GradedLine => ({
  id: "card:a",
  label: "A",
  score: 2,
  gap: "g",
  pass: false,
  ...over,
});

test("a failed card line one point under a pass is small", () => {
  expect(isSmallGap(line({}))).toBe(true);
  expect(cardOfLine(line({ id: "card:build-x" }))).toBe("build-x");
});

test("nothing else is small", () => {
  expect(isSmallGap(line({ pass: true, score: 4 }))).toBe(false);
  expect(isSmallGap(line({ id: "c1" }))).toBe(false);
  expect(isSmallGap(line({ id: "scope" }))).toBe(false);
  expect(isSmallGap(line({ score: 1 }))).toBe(false);
  expect(isSmallGap(line({ regression: true }))).toBe(false);
  expect(
    isSmallGap(line({ decision: { question: "q?", options: [{ label: "a" }, { label: "b" }] } })),
  ).toBe(false);
});

test("a grade fails only small when every failed line is small and one failed", () => {
  expect(failsOnlySmall([line({}), line({ id: "c1", pass: true, score: 4 })])).toBe(true);
  expect(failsOnlySmall([line({}), line({ id: "c1" })])).toBe(false);
  expect(failsOnlySmall([line({ pass: true, score: 4 })])).toBe(false);
});

test("the last counted pass is the one that reaches the cap", () => {
  const red = (n: number): PassRecord[] =>
    Array.from({ length: n }, () => ({ build: "b", result: "red", class: "judge" }));
  expect(usesUpCap(red(1), 0, 2)).toBe(true);
  expect(usesUpCap(red(0), 0, 2)).toBe(false);
  expect(usesUpCap(red(1), 1, 2)).toBe(false);
  expect(usesUpCap([{ build: "b", result: "red", class: "infra" }], 0, 2)).toBe(false);
});
