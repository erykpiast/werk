import { expect, test } from "bun:test";
import type { BoardDecision } from "../board/fold";
import {
  buildDigest,
  DIGEST_TITLES,
  type DigestInput,
  digestText,
  stampText,
  waitingOn,
} from "./run-digest";
import { measureLines, passesTrend } from "./run-measures";

const measures = {
  arbiter: { gap: 0, dispute: 0 },
  mainLine: { base: { red: 0, total: 0 }, heldOut: { red: 0, total: 0 } },
  money: { over: 0, green: 0 },
  trend: passesTrend([]),
};

const empty: DigestInput = {
  questions: [],
  parked: [],
  waitingOn: {},
  decisions: [],
  rulings: [],
  merged: [],
  unbuilt: [],
  maskedRed: [],
  heldOut: { ran: true, commit: "abcdef123", evidence: [] },
  stamp: { commit: "1234567890" },
  measures,
};

const section = (input: DigestInput, title: string) =>
  buildDigest(input).find((s) => s.title === title)?.lines;

test("the sections appear in the stated order, and an empty one says none", () => {
  const sections = buildDigest(empty);
  expect(sections.map((s) => s.title)).toEqual([...DIGEST_TITLES]);
  expect(sections[0]?.lines).toEqual(["none"]);
  expect(sections[8]?.lines[0]).toBe("pipeline 1234567");
  expect(sections[8]?.lines).toContain("arbiter: 0 starts (gap 0, dispute 0)");
});

test("a parked ticket lists its reason and the tickets that wait on it", () => {
  const tickets = [
    { id: "app/1", blockedBy: [] },
    { id: "app/2", blockedBy: ["app/1"] },
    { id: "app/3", blockedBy: ["app/2"] },
    { id: "app/4", blockedBy: [] },
  ];
  expect(waitingOn(tickets, "app/1").sort()).toEqual(["app/2", "app/3"]);
  const lines = section(
    {
      ...empty,
      parked: [
        { id: "app/1", reason: "cap\nreached" },
        { id: "app/4", reason: "x" },
      ],
      waitingOn: { "app/1": ["app/2", "app/3"] },
    },
    "Parked tickets",
  );
  expect(lines).toEqual([
    "app/1: cap reached; waiting on it: app/2, app/3",
    "app/4: x; no ticket waits on it",
  ]);
});

test("questions, decisions and rulings print each in one line", () => {
  const d = {
    id: "app/1 d1",
    ticket: "app/1",
    question: "Q?",
    options: [{ label: "A" }, { label: "B" }],
    chosen: 1,
    rule: "Use B.",
  } as BoardDecision;
  expect(
    section(
      {
        ...empty,
        questions: [
          {
            ticket: "app/2",
            build: "b",
            question: "Which?",
            reason: "no card",
            options: [{ label: "X", why: "fast" }, { label: "Y" }],
          },
        ],
      },
      DIGEST_TITLES[0],
    ),
  ).toEqual(["app/2: Which? (no card)", "  - X: fast", "  - Y"]);
  expect(
    section(
      {
        ...empty,
        decisions: [d],
        rulings: [
          { ticket: "app/1", build: "b", line: "c1", ruling: "waive", reason: "false finding" },
        ],
      },
      DIGEST_TITLES[2],
    ),
  ).toEqual(["app/1 d1: Use B. (question: Q?; chosen: B)", "app/1 c1: waive: false finding"]);
});

test("merged tickets show passes and cost, and unbuilt tickets name the budget", () => {
  const input: DigestInput = {
    ...empty,
    merged: [
      { id: "app/1", passes: 1, usd: 0.5 },
      { id: "app/2", passes: 3, usd: 12.345 },
    ],
    unbuilt: ["app/5"],
    unbuiltReason: "budget: the finished builds cost $9.00, over the budget of $5.00",
    review: [{ theme: "Names", cards: [{ id: "c", sentence: "ok", action: "kept" }] }],
    maskedRed: [{ ticket: "app/1", tests: ["a test", "b test"] }],
  };
  expect(section(input, DIGEST_TITLES[4])).toEqual([
    "app/1: 1 pass, $0.50",
    "app/2: 3 passes, $12.35",
  ]);
  expect(section(input, DIGEST_TITLES[5])).toEqual([
    "budget: the finished builds cost $9.00, over the budget of $5.00",
    "app/5",
  ]);
  expect(section(input, DIGEST_TITLES[3])).toEqual(["Names:", "  #c (kept): ok"]);
  expect(section(input, DIGEST_TITLES[6])).toEqual(["app/1: a test, b test"]);
  expect(section({ ...empty, unbuiltReason: "budget: x" }, DIGEST_TITLES[5])).toEqual(["none"]);
});

test("the held-out evidence keeps red and not-run steps apart", () => {
  const lines = section(
    {
      ...empty,
      heldOut: {
        ran: true,
        commit: "abcdef123",
        evidence: [
          { ticket: "app/1", step: "s1", result: "green" },
          { ticket: "app/1", step: "s2", result: "red", title: "Given a\nWhen b", reason: "boom" },
          { ticket: "app/2", step: "s1", result: "not-run", reason: "binder error" },
        ],
      },
    },
    DIGEST_TITLES[7],
  );
  expect(lines).toEqual([
    "final tree abcdef1: 1 green, 1 red, 1 not run",
    "red:",
    "  app/1 s2: Given a When b (boom)",
    "not run:",
    "  app/2 s1 (binder error)",
  ]);
  expect(
    section({ ...empty, heldOut: { ran: false, reason: "no main line" } }, DIGEST_TITLES[7]),
  ).toEqual(["the final held-out run did not run: no main line"]);
});

test("the digest prints as text, and a stamp with changes shows its hash", () => {
  expect(stampText({ commit: "1234567890", hash: "ab" })).toBe("1234567+ab");
  const text = digestText(buildDigest(empty));
  expect(text[0]).toBe(`${DIGEST_TITLES[0]}:`);
  expect(text[1]).toBe("  none");
  expect(text).toContain(`  ${measureLines(measures)[0]}`);
});
