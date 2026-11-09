import { expect, test } from "bun:test";
import type { BoardState } from "../board/fold";
import type { MapState } from "../map/fold";
import {
  carry,
  closureCards,
  criteriaOf,
  DIFF_LIMIT,
  failedLines,
  gradeFailureText,
  gradeLines,
  gradePrompt,
  lastGradeOf,
  missingIds,
  obligationRecord,
  parseReply,
  settle,
  whatToBuild,
} from "./grade";

const TICKET = `title: T
cites: a
blocked_by:
stories: 1
touches: x

## What to build

Make the thing.

## Acceptance criteria

- [ ] First.
- [x] Second.

## Checks

- \`make test\`
`;

const node = (id: string, extra: object = {}) => ({
  id,
  kind: "card",
  title: `Card ${id}`,
  why: "w",
  body: "",
  status: "decided",
  ghost: false,
  ...extra,
});

function map(): MapState {
  return {
    nodes: new Map<string, object>([
      ["a", node("a", { parent: "root" })],
      ["root", node("root")],
      ["dep", node("dep")],
      ["open", node("open", { status: "open" })],
      ["ghost", node("ghost", { ghost: true })],
      ["opt", { id: "opt", kind: "option", title: "O", whyNot: "bad" }],
    ]),
    links: [
      { type: "depends_on", from: "a", to: "dep" },
      { type: "depends_on", from: "dep", to: "open" },
      { type: "depends_on", from: "dep", to: "ghost" },
      { type: "alternative_to", from: "opt", to: "dep" },
    ],
  } as unknown as MapState;
}

test("the criteria and What to build are read from the ticket", () => {
  expect(criteriaOf(TICKET)).toEqual(["First.", "Second."]);
  expect(whatToBuild(TICKET)).toBe("Make the thing.");
});

test("the closure holds the decided cards reached by dependency and parent, and no other", () => {
  const cards = closureCards(map(), ["a"]);
  expect(cards.map((c) => c.id)).toEqual(["a", "root", "dep"]);
  expect(cards[2]?.rejected).toEqual([{ title: "O", whyNot: "bad" }]);
  expect(closureCards(map(), ["open", "nope"])).toEqual([]);
});

test("a grade has a delivery line per criterion, a contradiction line per card and one scope line", () => {
  const lines = gradeLines(["First.", "Second."], [{ id: "a", title: "A" }]);
  expect(lines.map((l) => `${l.id}:${l.kind}`)).toEqual([
    "c1:delivery",
    "c2:delivery",
    "card:a:contradiction",
    "scope:scope",
  ]);
});

const wanted = ["c1", "scope"];

test("a reply is read from raw JSON or a fenced block, and bad verdicts are dropped", () => {
  const body = {
    verdicts: [
      { line: "c1", score: 2, gap: " a.ts:1 ", regression: true },
      { line: "c1", score: 5 },
      { line: "scope", score: 9 },
      { line: "other", score: 4 },
      { line: "scope", score: 4 },
      null,
    ],
    advice: ["a choice", 3, " "],
  };
  const raw = parseReply(JSON.stringify(body), wanted);
  expect(raw?.verdicts).toEqual([
    { id: "c1", score: 2, gap: "a.ts:1", regression: true },
    { id: "scope", score: 4, gap: "", regression: false },
  ]);
  expect(raw?.advice).toEqual(["a choice"]);
  const fenced = parseReply(`Here:\n\`\`\`json\n${JSON.stringify(body)}\n\`\`\``, wanted);
  expect(fenced?.verdicts).toHaveLength(2);
});

test("a reply with no verdict list is unreadable", () => {
  expect(parseReply(undefined, wanted)).toBeUndefined();
  expect(parseReply("no json here", wanted)).toBeUndefined();
  expect(parseReply('{"verdicts":"x"}', wanted)).toBeUndefined();
  expect(parseReply('{"verdicts":[]}', wanted)?.verdicts).toEqual([]);
  expect(parseReply('{"verdicts":[{"line":"c1","score":3}]}', wanted)?.advice).toEqual([]);
});

const lines = gradeLines(["First."], []);

test("a line with no verdict is listed as missing", () => {
  expect(missingIds(lines, [{ id: "c1" }])).toEqual(["scope"]);
});

test("a score of 3 or more passes, and a fail with no gap gets a placeholder gap", () => {
  const v = (id: string, score: number, regression = false) => ({ id, score, gap: "", regression });
  const settled = settle(lines, [v("c1", 3), v("scope", 2)], []);
  expect(settled.map((l) => l.pass)).toEqual([true, false]);
  expect(settled[1]?.gap).toBe("the grader named no gap");
});

test("a line that passed before fails only as a regression, and one that failed before passes when its gap closes", () => {
  const before = [
    { id: "c1", label: "", score: 4, gap: "", pass: true },
    { id: "scope", label: "", score: 1, gap: "g", pass: false },
  ];
  const quiet = settle(
    lines,
    [
      { id: "c1", score: 2, gap: "small", regression: false },
      { id: "scope", score: 2, gap: "still", regression: false },
    ],
    before,
  );
  expect(quiet.map((l) => l.pass)).toEqual([true, false]);
  const broke = settle(lines, [{ id: "c1", score: 2, gap: "broken", regression: true }], before);
  expect(broke[0]).toMatchObject({ pass: false, regression: true });
  const closed = settle(lines, [{ id: "scope", score: 4, gap: "", regression: false }], before);
  expect(closed[0]?.pass).toBe(true);
});

test("a line left out of a grade keeps its earlier verdict for the next grade", () => {
  const earlier = [
    { id: "c1", label: "", score: 2, gap: "g", pass: false },
    { id: "scope", label: "", score: 5, gap: "", pass: true },
  ];
  const grade = {
    lines: [{ id: "scope", label: "", score: 4, gap: "", pass: true }],
    missing: ["c1"],
    advice: [],
  };
  expect(carry(earlier, grade).map((l) => `${l.id}:${l.score}`)).toEqual(["c1:2", "scope:4"]);
  expect(failedLines({ ...grade, lines: earlier })).toHaveLength(1);
});

test("the failure text for the next brief quotes each failed line and its gap", () => {
  const text = gradeFailureText({
    lines: [
      {
        id: "c1",
        label: "First.",
        score: 2,
        gap: "a.ts:3 is missing",
        pass: false,
        regression: true,
      },
      { id: "scope", label: "s", score: 5, gap: "", pass: true },
    ],
    missing: [],
    advice: [],
  });
  expect(text).toContain('c1 "First." scored 2 (regression): a.ts:3 is missing');
  expect(text).not.toContain("scope");
});

test("the last grade of a ticket is the latest grade among its builds", () => {
  const grade = (score: number) => ({
    lines: [{ id: "c1", label: "", score, gap: "", pass: score >= 3 }],
    missing: [],
    advice: [],
  });
  const board = {
    tickets: new Map(),
    builds: {
      b1: { ticket: "t", pid: 1, cap: 5, passes: 1, grade: grade(2) },
      b2: { ticket: "other", pid: 1, cap: 5, passes: 1, grade: grade(5) },
      b3: { ticket: "t", pid: 1, cap: 5, passes: 1, grade: grade(4) },
      b4: { ticket: "t", pid: 1, cap: 5, passes: 0 },
    },
  } as unknown as BoardState;
  expect(lastGradeOf(board, "t")[0]?.score).toBe(4);
  expect(lastGradeOf(board, "none")).toEqual([]);
});

test("the obligation record says open, followed or decided", () => {
  const decisions = [{ id: "d1", build: "b", rule: "Use X." }] as never;
  expect(obligationRecord(undefined, [], "b")).toContain("Open");
  const base = { build: "b", ticket: "t", cards: [] };
  expect(
    obligationRecord({ ...base, closed: { how: "followed", cards: ["a", "b"] } }, [], "b"),
  ).toContain("No new decision. The pass named these cards: #a, #b");
  expect(
    obligationRecord({ ...base, closed: { how: "decided", cards: [] } }, decisions, "b"),
  ).toContain("d1: Use X.");
  expect(obligationRecord({ ...base, closed: { how: "decided", cards: [] } }, [], "b")).toContain(
    "No decision text",
  );
});

const input = {
  diff: "+x",
  ticketText: TICKET,
  storyLines: ["1. As a person"],
  criteria: ["First."],
  closure: closureCards(map(), ["a"]),
  decisions: [{ id: "d1", rule: "Use X.", why: "safe" }] as never,
  obligation: "No new decision.",
  wantsAdvice: true,
  lines,
  earlier: [],
};

test("the prompt holds the diff, What to build, criteria, stories, closure, decisions and obligation", () => {
  const prompt = gradePrompt(input);
  for (const part of [
    "+x",
    "## What to build\n\nMake the thing.",
    "c1. First.",
    "1. As a person",
    "### #root — Card root",
    "d1: Use X. safe",
    "No new decision.",
    "Name each choice in the diff",
    "This is the first grade",
    "- scope (scope)",
  ]) {
    expect(prompt).toContain(part);
  }
});

test("a later grade's prompt lists the failed and passed lines, and a long diff is cut", () => {
  const earlier = [
    { id: "c1", label: "", score: 1, gap: "empty list", pass: false },
    { id: "scope", label: "", score: 5, gap: "", pass: true },
  ];
  const prompt = gradePrompt({
    ...input,
    earlier,
    wantsAdvice: false,
    closure: [],
    decisions: [],
    storyLines: [],
    diff: "x".repeat(DIFF_LIMIT + 5),
  });
  expect(prompt).toContain("- c1 failed (1): empty list");
  expect(prompt).toContain("- scope passed (5)");
  expect(prompt).toContain("the diff is cut here");
  expect(prompt).not.toContain("Name each choice");
});

test("a waive ruling passes a failed line unless the grader marks a regression", async () => {
  const { applyRulings } = await import("./grade");
  const line = { id: "c1", label: "l", score: 2, gap: "g", pass: false };
  const ruling = { ticket: "t", build: "b", line: "c1", ruling: "waive" as const, reason: "ok" };
  const grade = { lines: [line], missing: [], advice: [] };
  expect(applyRulings(grade, [ruling], "t").lines[0]).toMatchObject({ pass: true });
  expect(applyRulings(grade, [ruling], "other").lines[0]).toMatchObject({ pass: false });
  const regression = { ...grade, lines: [{ ...line, regression: true }] };
  expect(applyRulings(regression, [ruling], "t").lines[0]).toMatchObject({ pass: false });
  expect(applyRulings(grade, [{ ...ruling, ruling: "uphold" }], "t").lines[0]).toMatchObject({
    pass: false,
  });
});
