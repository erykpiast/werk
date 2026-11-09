import { expect, test } from "bun:test";
import {
  disputedLines,
  firstOptionStands,
  parseDisputeAnswer,
  parseGapAnswer,
  sameAreaTwice,
} from "./arbiter";

const gap = {
  question: "How is the list sorted?",
  options: [{ label: "by name", recommended: true }, { label: "by date" }],
};
const decided = (extra: object = {}) =>
  JSON.stringify({
    verdict: "decided",
    chosen: "By Name",
    rule: "Sort by name.",
    why: "recommended",
    review: "a person prefers dates",
    refines: "c",
    ...extra,
  });

test("a decided answer picks an option by its label and refines a known card", () => {
  const answer = parseGapAnswer(decided(), gap, ["c", "d"]);
  expect(answer).toMatchObject({ kind: "decided", chosen: 0, refines: "c", basis: [] });
});

test("an answer that names no option, or no fields, is no answer", () => {
  expect(parseGapAnswer(decided({ chosen: "by size" }), gap, ["c"])).toBeUndefined();
  expect(parseGapAnswer(decided({ why: "" }), gap, ["c"])).toBeUndefined();
  expect(parseGapAnswer("no json", gap, ["c"])).toBeUndefined();
  expect(parseGapAnswer(undefined, gap, ["c"])).toBeUndefined();
});

test("a blocked answer needs its reason", () => {
  const blocked = JSON.stringify({ verdict: "blocked", reason: "needs a secret" });
  expect(parseGapAnswer(blocked, gap, ["c"])).toEqual({
    kind: "blocked",
    reason: "needs a secret",
  });
  expect(parseGapAnswer(JSON.stringify({ verdict: "blocked" }), gap, ["c"])).toBeUndefined();
});

test("a basis line keeps only known cards other than the refined one", () => {
  const basis = [
    { card: "d", why: "takes d" },
    { card: "c", why: "same" },
    { card: "zz", why: "unknown" },
  ];
  expect(parseGapAnswer(decided({ basis }), gap, ["c", "d"])).toMatchObject({
    basis: [{ card: "d", why: "takes d" }],
  });
});

test("the first option stands when the arbiter cannot answer", () => {
  expect(firstOptionStands(gap, ["c"])).toMatchObject({ kind: "decided", chosen: 0, refines: "c" });
});

test("a ruling is waive or uphold with a reason", () => {
  expect(parseDisputeAnswer('{"ruling":"waive","reason":"the card allows it"}')).toEqual({
    ruling: "waive",
    reason: "the card allows it",
  });
  expect(parseDisputeAnswer('{"ruling":"maybe","reason":"x"}')).toBeUndefined();
  expect(parseDisputeAnswer('{"ruling":"waive"}')).toBeUndefined();
});

const line = (id: string, extra: object = {}) => ({
  id,
  label: id,
  score: 2,
  gap: "g",
  pass: false,
  ...extra,
});
const named = (lines: string[] = []) => ({
  ticket: "t",
  build: "b",
  cause: "false finding",
  reason: "r",
  lines,
});

test("a line is disputed when it was named, failed before and fails again, with no ruling yet", () => {
  const input = {
    named: [named(["c1"])],
    failedNow: [line("c1"), line("c2")],
    failedBefore: ["c1", "c2"],
    ruled: [],
  };
  expect(disputedLines(input).map((d) => d.line.id)).toEqual(["c1"]);
  expect(disputedLines({ ...input, ruled: ["c1"] })).toEqual([]);
  expect(disputedLines({ ...input, failedBefore: ["c2"] })).toEqual([]);
  expect(disputedLines({ ...input, failedNow: [line("c1", { regression: true })] })).toEqual([]);
  expect(disputedLines({ ...input, named: [named()] }).map((d) => d.line.id)).toEqual(["c1", "c2"]);
});

test("findings in one area on two passes in a row make a decision pass", () => {
  const red = (...ids: string[]) => ({ result: "red", red: ids });
  expect(sameAreaTwice([red("grade:c1"), red("grade:c1", "grade:c2")])).toBe(true);
  expect(sameAreaTwice([red("review:design:a.ts"), red("review:design:b.ts")])).toBe(true);
  expect(sameAreaTwice([red("grade:c1"), red("grade:c2")])).toBe(false);
  expect(sameAreaTwice([red("check:test"), red("check:test")])).toBe(false);
  expect(sameAreaTwice([red("grade:c1")])).toBe(false);
  expect(sameAreaTwice([red("grade:c1"), { result: "green" }])).toBe(false);
});
