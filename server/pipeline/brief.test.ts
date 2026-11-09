import { expect, test } from "bun:test";
import { buildBrief, failureText, ticketChecks } from "./brief";

const ticketText = `title: T
cites: a
blocked_by:
stories: 1
touches: x

## What to build

Build it.

## Acceptance criteria

- [ ] It works.

## Checks

- \`make test\`
- \`make lint\`
`;

const input = {
  ticketText,
  storyLines: ["1. As a person, I want x"],
  cards: [
    {
      id: "a",
      title: "Card A",
      why: "because",
      body: "The rule.",
      rejected: [{ title: "Other way", whyNot: "too slow" }],
    },
  ],
  checks: ["test", "lint"],
  obligation: "build-b1",
  ticketId: "app/1",
  decidedCards: [
    { id: "a", title: "Card A" },
    { id: "z", title: "Card Z" },
  ],
  decisions: [
    {
      id: "app/1 d1",
      ticket: "app/1",
      question: "q",
      options: [{ label: "x" }],
      chosen: 0,
      rule: "The cap is five.",
      why: "It is easy to undo.",
      review: "r",
      refines: "a",
      basis: [],
    },
  ],
  ports: { first: 41000, last: 41099 },
};

test("the brief starts with the skill and holds every part", () => {
  const brief = buildBrief(input);
  expect(brief.startsWith("/implement")).toBe(true);
  for (const part of [
    "Build it.",
    "It works.",
    "1. As a person",
    "#a — Card A",
    "Rejected: Other way — too slow",
    "`make lint`",
    "build-b1",
    "41000 to 41099",
    "Do not weaken, skip, or delete a test",
    "Ask no question",
    "Record a decision",
  ]) {
    expect(brief).toContain(part);
  }
});

test("the brief lists every decided card and the earlier decisions of the run", () => {
  const brief = buildBrief(input);
  expect(brief).toContain("- #z — Card Z");
  expect(brief).toContain("- #a — Card A");
  expect(brief).toContain("app/1 d1: The cap is five.");
  expect(brief).toContain('werk search "<term>"');
  expect(brief).toContain("werk decide app/1");
  expect(brief).toContain("werk followed build-b1");
  expect(brief).toContain("A name, a path, a port");
});

test("the first pass is told nothing is done, and a later pass gets the failure", () => {
  expect(buildBrief(input)).toContain("Nothing is done yet");
  const later = buildBrief({ ...input, failure: "make test failed\nboom" });
  expect(later).toContain("boom");
  expect(later).not.toContain("Nothing is done yet");
});

test("empty parts say none", () => {
  const brief = buildBrief({
    ...input,
    storyLines: [],
    cards: [],
    checks: [],
    decidedCards: [],
    decisions: [],
  });
  expect(brief.match(/None\./g)).toHaveLength(5);
});

test("the checks are the make targets of the Checks section", () => {
  expect(ticketChecks(ticketText)).toEqual(["test", "lint"]);
  expect(ticketChecks("no sections")).toEqual([]);
});

test("a failure keeps its step and the end of its output, within the limit", () => {
  const text = failureText("make test failed", `${"x".repeat(9000)}THE END`);
  expect(text.length).toBeLessThanOrEqual(4000);
  expect(text.startsWith("make test failed\n")).toBe(true);
  expect(text.endsWith("THE END")).toBe(true);
  expect(failureText("s", "short")).toBe("s\nshort");
});
