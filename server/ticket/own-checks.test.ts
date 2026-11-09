import { describe, expect, test } from "bun:test";
import { findPath, MAX_LENGTH, ownChecks, readsAsPath } from "./own-checks";
import { parseTicket } from "./parse";

const valid = `title: A person can reopen a card
cites: map-reopen
blocked_by: 2
stories: 4, 7
touches: map view, decision log

## What to build

A person opens a decided card and presses reopen.

## Acceptance criteria

- [ ] A reopened card shows as open.

## Checks

- \`make test\`
- \`make e2e\`
`;

const check = (text: string, name = "03-x.md") => ownChecks(parseTicket(name, text));
const keys = (text: string) => check(text).map((f) => `${f.check}/${f.field}`);

describe("ownChecks", () => {
  test("a valid ticket passes, with empty cites and stories", () => {
    expect(check(valid)).toEqual([]);
    expect(
      check(valid.replace("cites: map-reopen", "cites:").replace("stories: 4, 7", "stories:")),
    ).toEqual([]);
  });

  test("a file path anywhere fails no-paths with the field", () => {
    const text = valid.replace("presses reopen.", "presses reopen in server/map/fold.ts.");
    expect(check(text)).toEqual([
      {
        ticket: "03-x.md",
        check: "no-paths",
        field: "What to build",
        detail: "names a file path: server/map/fold.ts",
      },
    ]);
  });

  test("a missing touches line fails with the field", () => {
    expect(keys(valid.replace("touches: map view, decision log\n", ""))).toEqual([
      "header/touches",
    ]);
  });

  test("a missing title, section and an empty section fail", () => {
    expect(keys(valid.replace("title: A person can reopen a card", "title:"))).toContain(
      "title/title",
    );
    expect(keys(valid.replace("## Checks\n\n- `make test`\n- `make e2e`\n", ""))).toEqual([
      "sections/Checks",
    ]);
    expect(keys(valid.replace("A person opens a decided card and presses reopen.", ""))).toEqual([
      "what-to-build/What to build",
    ]);
    expect(keys(valid.replace("- [ ] A reopened card shows as open.", ""))).toEqual([
      "criteria/Acceptance criteria",
    ]);
  });

  test("a ticket over the length limit fails", () => {
    expect(keys(`${valid}\n${"x".repeat(MAX_LENGTH)}`)).toContain("length/file");
  });

  test("only make targets are checks", () => {
    expect(keys(valid.replace("- `make e2e`", "- `bun test`"))).toEqual(["checks-make/Checks"]);
    expect(keys(valid.replace("- `make e2e`", "- make e2e"))).toEqual([]);
  });

  test("module names that read as paths fail", () => {
    expect(keys(valid.replace("map view", "server/map"))).toContain("touches-names/touches");
  });

  test("header order and section order are checked", () => {
    const swapped = valid.replace(
      "cites: map-reopen\nblocked_by: 2",
      "blocked_by: 2\ncites: map-reopen",
    );
    expect(keys(swapped)).toEqual(["header/blocked_by"]);
    const reordered = `${valid.split("## What to build")[0]}## Acceptance criteria\n\n- [ ] x\n\n## What to build\n\nt\n\n## Checks\n`;
    expect(keys(reordered)).toContain("sections/Acceptance criteria");
  });

  test("blocked_by and stories hold numbers, and touches is not empty", () => {
    expect(keys(valid.replace("blocked_by: 2", "blocked_by: two"))).toEqual(["header/blocked_by"]);
    expect(keys(valid.replace("touches: map view, decision log", "touches:"))).toEqual([
      "header/touches",
    ]);
  });
});

describe("findPath", () => {
  test("finds paths, folders and file names", () => {
    expect(findPath("edit ./a")).toBe("./a");
    expect(findPath("see /etc/hosts")).toBe("/etc/hosts");
    expect(findPath("in `src/map/`")).toBe("src/map/");
    expect(findPath("package.json changes")).toBe("package.json");
    expect(findPath("~/work")).toBe("~/work");
  });
  test("leaves prose alone", () => {
    expect(findPath("Given/When/Then and/or I/O. See https://x.dev/a.md")).toBeUndefined();
    expect(findPath("The card goes back to open.")).toBeUndefined();
  });
  test("readsAsPath", () => {
    expect(readsAsPath("a/b")).toBe(true);
    expect(readsAsPath("fold.ts")).toBe(true);
    expect(readsAsPath("decision log")).toBe(false);
  });
});
