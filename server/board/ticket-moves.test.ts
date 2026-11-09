import { describe, expect, test } from "bun:test";
import { COLUMNS, canArchive, isColumn, isTicketId, moveRule, needsReason } from "./ticket-moves";

describe("moveRule", () => {
  test("allows exactly the moves a card names", () => {
    const allowed = [
      "blocked>ready",
      "ready>blocked",
      "ready>building",
      "building>merging",
      "building>ready",
      "building>blocked",
      "merging>done",
      "merging>ready",
      "merging>building",
    ];
    for (const from of COLUMNS) {
      for (const to of COLUMNS) {
        expect(moveRule(from, to) === undefined).toBe(allowed.includes(`${from}>${to}`));
      }
    }
  });

  test("names the rule, and a done ticket never moves", () => {
    expect(moveRule("ready", "done")).toContain("ready to done");
    expect(moveRule("done", "ready")).toContain("never moves");
  });
});

describe("reasons, archive and ids", () => {
  test("a move into blocked, or from blocked to ready, needs a reason", () => {
    expect(needsReason("ready", "blocked")).toBe(true);
    expect(needsReason("blocked", "ready")).toBe(true);
    expect(needsReason("ready", "building")).toBe(false);
  });
  test("a ready, blocked or building ticket can be archived", () => {
    expect(COLUMNS.filter(canArchive)).toEqual(["blocked", "ready", "building"]);
  });
  test("a ticket id is a subtree, a slash and a number", () => {
    expect(isTicketId("build/04")).toBe(true);
    expect(isTicketId("build")).toBe(false);
    expect(isTicketId("#build/4")).toBe(false);
    expect(isTicketId("build/x")).toBe(false);
    expect(isTicketId(4)).toBe(false);
    expect(isColumn("ready")).toBe(true);
    expect(isColumn("nope")).toBe(false);
  });
});
