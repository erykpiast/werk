import { describe, expect, test } from "bun:test";
import {
  applyAll,
  buildMap,
  decideAgain,
  decidedCard,
  openCard,
  reopen,
} from "../../../test/map-build";
import { reopened } from "./reopened";

describe("reopened", () => {
  test("bad input is refused", () => {
    const map = buildMap(decidedCard("x"));
    const check = (patch: Record<string, unknown>) =>
      reopened.check(map, { ...reopen("x"), ...patch });
    expect(check({ id: "" })).toContain("card id");
    expect(check({ id: "zz" })).toContain("unknown");
    expect(check({ reason: "later" })).toContain("one of");
    expect(check({ why: 3 })).toContain("text");
    expect(check({ date: "yesterday" })).toContain("YYYY-MM-DD");
    expect(check({})).toBeUndefined();
  });

  test("an open card, a ghost and a non-card refuse", () => {
    const map = buildMap([
      ...openCard("o"),
      { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "what" },
      { type: "added", id: "opt", kind: "option", title: "O", why: "w" },
    ]);
    expect(reopened.check(map, reopen("o"))).toContain("open card has nothing to reopen");
    expect(reopened.check(map, reopen("g"))).toContain("not a real card");
    expect(reopened.check(map, reopen("opt"))).toContain("not a real card");
  });

  test("a decided card reopens to open and records the change", () => {
    const map = buildMap(decidedCard("x"));
    applyAll(map, [reopen("x", "rejected", "wrong", "2026-10-10")]);
    expect(map.nodes.get("x")?.status).toBe("open");
    expect(map.changes).toEqual([
      { id: "x", reason: "rejected", why: "wrong", date: "2026-10-10", at: expect.any(Number) },
    ]);
  });

  test("a postponed card reopens again until it is decided", () => {
    const map = buildMap(decidedCard("x"));
    applyAll(map, [reopen("x", "postponed")]);
    expect(reopened.check(map, reopen("x", "invalidated"))).toBeUndefined();
    applyAll(map, [decideAgain("x")]);
    expect(reopened.check(map, reopen("x"))).toBeUndefined();
    applyAll(map, [reopen("x", "invalidated")]);
    expect(reopened.check(map, reopen("x"))).toContain("open card");
  });

  test("apply of an unknown card does nothing", () => {
    const map = buildMap();
    reopened.apply(map, reopen("zz"));
    expect(map.changes).toEqual([]);
  });
});
