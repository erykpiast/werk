import { describe, expect, test } from "bun:test";
import {
  applyAll,
  buildMap,
  confirm,
  decideAgain,
  decidedCard,
  dependsOn,
  openCard,
  reopen,
} from "../../test/map-build";
import { fixOrder, isStale, marksOf, staleMarks } from "./marks";

/** The marks worked example: C depends on B, B depends on A, K is a child of B. */
function example() {
  return buildMap([
    ...decidedCard("a"),
    ...decidedCard("b"),
    dependsOn("b", "a", "b shows what a charges for"),
    ...decidedCard("c"),
    dependsOn("c", "b"),
    ...decidedCard("k", "b"),
  ]);
}

describe("stale marks", () => {
  test("reopening A marks B only, with the change's reason, text, date and the link's reason", () => {
    const map = example();
    applyAll(map, [reopen("a", "invalidated", "Charging moves to usage.", "2026-10-10")]);
    expect(staleMarks(map)).toEqual([
      {
        kind: "stale",
        card: "b",
        origin: "a",
        reason: "invalidated",
        why: "Charging moves to usage.",
        date: "2026-10-10",
        at: expect.any(Number),
        link: { type: "depends_on", from: "b", to: "a", why: "b shows what a charges for" },
      },
    ]);
    expect(isStale(map, "c")).toBe(false);
    expect(isStale(map, "k")).toBe(false);
  });

  test("a rejected reopen marks too, and a postponed one marks nothing here", () => {
    const rejected = example();
    applyAll(rejected, [reopen("a", "rejected")]);
    expect(marksOf(rejected, "b")[0]?.reason).toBe("rejected");
    const postponed = example();
    applyAll(postponed, [reopen("a", "postponed")]);
    expect(staleMarks(postponed)).toEqual([]);
  });

  test("a child of the reopened card is marked through its refines link", () => {
    const map = example();
    applyAll(map, [reopen("b")]);
    const marks = marksOf(map, "k");
    expect(marks).toHaveLength(1);
    expect(marks[0]?.link).toEqual({ type: "refines", from: "k", to: "b", why: "" });
    expect(isStale(map, "c")).toBe(true);
  });

  test("a link made after the change carries no mark, and a link made again is new", () => {
    const map = example();
    applyAll(map, [reopen("a"), ...openCard("n"), dependsOn("n", "a")]);
    expect(isStale(map, "n")).toBe(false);
    applyAll(map, [
      { type: "unlinked", from: "b", to: "a", link: "depends_on" },
      dependsOn("b", "a", "again"),
    ]);
    expect(isStale(map, "b")).toBe(false);
  });

  test("a new reason on the same link keeps its mark", () => {
    const map = example();
    applyAll(map, [reopen("a")]);
    const before = marksOf(map, "b")[0]?.at;
    const link = map.links.find((l) => l.from === "b" && l.to === "a");
    if (link) link.why = "a new reason";
    expect(marksOf(map, "b")[0]?.at).toBe(before as number);
    expect(marksOf(map, "b")[0]?.link.why).toBe("a new reason");
  });

  test("supported_by and alternative_to links carry no mark", () => {
    const map = example();
    map.links.push({ from: "b", to: "a", type: "supported_by", why: "w", at: 1 });
    applyAll(map, [reopen("a")]);
    expect(staleMarks(map).map((mark) => mark.card)).toEqual(["b"]);
  });

  test("a confirm clears the mark, and a later change marks again", () => {
    const map = example();
    applyAll(map, [reopen("a"), decideAgain("a"), confirm("b", ["a"])]);
    expect(isStale(map, "b")).toBe(false);
    applyAll(map, [reopen("a"), decideAgain("a")]);
    expect(isStale(map, "b")).toBe(true);
  });

  test("a ghost carries no mark, and an accepted ghost's links start at its accept", () => {
    const map = example();
    applyAll(map, [
      { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "what" },
      dependsOn("g", "a"),
      reopen("a"),
    ]);
    expect(isStale(map, "g")).toBe(false);
    applyAll(map, [{ type: "accepted", id: "g" }]);
    expect(isStale(map, "g")).toBe(false);
  });

  test("a dependent that was removed from the map carries no mark", () => {
    const map = example();
    applyAll(map, [reopen("a")]);
    map.nodes.delete("b");
    expect(staleMarks(map)).toEqual([]);
  });
});

describe("fix order", () => {
  test("a card comes after the marked cards it depends on or sits under", () => {
    const map = example();
    applyAll(map, [reopen("b")]);
    expect(fixOrder(map, ["k", "c"])).toEqual(["k", "c"]);
    const chain = example();
    applyAll(chain, [reopen("a"), decideAgain("a")]);
    expect(fixOrder(chain, ["c", "b"])).toEqual(["b", "c"]);
    expect(fixOrder(chain, ["k", "b"])).toEqual(["b", "k"]);
  });

  test("a loop in the links is kept as it stands", () => {
    const map = example();
    map.links.push({ from: "a", to: "c", type: "depends_on", why: "w" });
    map.links.push({ from: "c", to: "a", type: "depends_on", why: "w" });
    expect(fixOrder(map, ["a", "c"])).toEqual(["a", "c"]);
    expect(fixOrder(map, [])).toEqual([]);
  });
});
