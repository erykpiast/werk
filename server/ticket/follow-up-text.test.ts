import { expect, test } from "bun:test";
import { cutPaths, followUpText, redFollowUpText } from "./follow-up-text";
import { findPath, ownChecks } from "./own-checks";
import { parseTicket } from "./parse";

const SOURCE = `title: Source
cites: a
blocked_by:
stories: 1
touches: grader, board

## What to build

Make it.

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
- \`make lint\`
`;

test("a file path is cut to the bare file name", () => {
  expect(cutPaths("see server/pipeline/grade.ts line 4")).toBe("see **grade.ts** line 4");
  expect(cutPaths("in /abs/dir/x.ts and ./y/z.json")).toBe("in **x.ts** and **z.json**");
  expect(cutPaths("the folder server/pipeline/ holds it")).toBe("the folder pipeline holds it");
  expect(cutPaths("and/or Given/When")).toBe("and/or Given/When");
  expect(cutPaths("no path here")).toBe("no path here");
});

test("a bare file name quoted this way is no path to the own check", () => {
  expect(findPath(cutPaths("server/pipeline/grade.ts:42 breaks"))).toBeUndefined();
});

test("the follow-up cites the cards, quotes the gaps and waits on the source", () => {
  const text = followUpText({
    sourceTitle: "Source",
    sourceNumber: 3,
    sourceText: SOURCE,
    gaps: [
      { card: "c1", score: 2, gap: "uses server/a/b.ts\nwrongly" },
      { card: "c2", score: 2, gap: "plain" },
      { card: "c1", score: 2, gap: "again" },
    ],
  });
  expect(text).toContain("cites: c1, c2\n");
  expect(text).toContain("blocked_by: 3\n");
  expect(text).toContain("touches: grader, board\n");
  expect(text).toContain("- #c1 scored 2: uses **b.ts** wrongly");
  expect(text).not.toContain("server/a");
  expect(text).toContain("- `make test`\n- `make lint`");
  expect(text.match(/- \[ \]/g)?.length).toBe(2);
});

test("the red-check follow-up names each check with its tail, cites the source's cards and waits on nothing", () => {
  const text = redFollowUpText({
    sourceTitle: "Source",
    cites: ["a", "b"],
    touches: "grader, board",
    reds: [
      { check: "test", output: `${"noise\n".repeat(500)}## fail in server/x/y.ts\nlast line` },
      { check: "lint", output: "bad" },
    ],
  });
  expect(text).toContain("cites: a, b\n");
  expect(text).toContain("blocked_by:\n");
  expect(text).toContain("- `make test`\n- `make lint`");
  expect(text).toContain("    last line");
  expect(text).not.toContain("server/x");
  expect(text.length).toBeLessThan(4000);
  const parsed = parseTicket("t", text);
  expect(ownChecks(parsed)).toEqual([]);
  expect(parsed.sections.Checks?.filter((l) => l.trim() !== "")).toHaveLength(2);
});
