import { describe, expect, test } from "bun:test";
import { listOf, numbersOf, parseTicket, ticketNumber } from "./parse";

const text = `title: A title
cites: a, b
blocked_by:
stories: 4, 7
touches: map view

## What to build

Text.

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`;

describe("parseTicket", () => {
  test("reads the header lines and the sections", () => {
    const t = parseTicket("02-x.md", text);
    expect(t.header.title).toBe("A title");
    expect(t.header.blocked_by).toBe("");
    expect(t.headerOrder).toEqual(["title", "cites", "blocked_by", "stories", "touches"]);
    expect(t.sectionOrder).toEqual(["What to build", "Acceptance criteria", "Checks"]);
    expect(t.sections.Checks?.join("\n")).toContain("make test");
  });

  test("a missing line stays absent", () => {
    expect(parseTicket("a.md", "title: x\n").header.touches).toBeUndefined();
  });

  test("a header line after a heading is not a header line", () => {
    expect(parseTicket("a.md", "## Checks\ntitle: x\n").header.title).toBeUndefined();
  });
});

describe("numbers", () => {
  test("a ticket number is the leading digits of the file name", () => {
    expect(ticketNumber("02-reopen.md")).toBe(2);
    expect(ticketNumber("reopen.md")).toBeUndefined();
  });
  test("lists and numbers", () => {
    expect(listOf(" a, b ,, ")).toEqual(["a", "b"]);
    expect(listOf(undefined)).toEqual([]);
    expect(numbersOf("1, 2")).toEqual([1, 2]);
    expect(numbersOf("1, x")).toBeUndefined();
    expect(numbersOf("")).toEqual([]);
  });
});
