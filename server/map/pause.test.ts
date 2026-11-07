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
import { basisState, decideCheck } from "./decide";
import { isStale } from "./marks";
import { isPaused, isPostponed, pausedMarks, pausedOf } from "./pause";
import { traceLines } from "./trace";

/** The pause worked example: M depends on P, Q on M and X. */
function example() {
  return buildMap([
    ...decidedCard("p"),
    ...decidedCard("x"),
    ...decidedCard("m"),
    dependsOn("m", "p", "m takes p"),
    ...decidedCard("q"),
    dependsOn("q", "m", "q takes m"),
    dependsOn("q", "x", "q takes x"),
  ]);
}

describe("pause", () => {
  test("the six steps of the worked example", () => {
    const map = example();
    const word = (id: string) =>
      isPostponed(map, id)
        ? "postponed"
        : isStale(map, id)
          ? "stale"
          : isPaused(map, id)
            ? "paused"
            : "none";
    applyAll(map, [reopen("p", "postponed", "later")]);
    expect([word("p"), word("m"), word("q")]).toEqual(["postponed", "paused", "paused"]);
    applyAll(map, [reopen("x")]);
    expect(isStale(map, "q")).toBe(true);
    expect(isPaused(map, "q")).toBe(true);
    applyAll(map, [decideAgain("x")]);
    applyAll(map, [confirm("q", ["m", "x"])]);
    expect(word("q")).toBe("paused");
    applyAll(map, [...openCard("n"), dependsOn("n", "m")]);
    expect(isPaused(map, "n")).toBe(false);
    expect(basisState(map, "m")).toBe("decided");
    expect(decideCheck(map, "n").some((m) => m.fact === "basis")).toBe(false);
    applyAll(map, [decideAgain("p")]);
    expect([word("p"), word("m"), word("q")]).toEqual(["none", "none", "none"]);
  });

  test("the paused trace names the cards between, nearest first, and the last hop", () => {
    const map = example();
    applyAll(map, [reopen("p", "postponed", "later", "2026-10-10")]);
    expect(pausedOf(map, "m")[0]?.via).toEqual([]);
    const [mark] = pausedOf(map, "q");
    expect(mark?.via).toEqual(["m"]);
    expect(traceLines(mark as NonNullable<typeof mark>)).toEqual([
      "PAUSED from #p, postponed, 2026-10-10",
      "  later",
      "  via m (nearest to p first)",
      "  last hop: depends_on",
    ]);
  });

  test("a pause reaches children over refines", () => {
    const map = buildMap([...decidedCard("p"), ...decidedCard("c", "p"), ...decidedCard("d", "c")]);
    applyAll(map, [reopen("p", "postponed")]);
    expect(pausedMarks(map).map((m) => [m.card, m.lastHop])).toEqual([
      ["c", "refines"],
      ["d", "refines"],
    ]);
  });

  test("a later reopen with another reason ends the postponement", () => {
    const map = example();
    applyAll(map, [reopen("p", "postponed"), reopen("p", "invalidated")]);
    expect(pausedMarks(map)).toEqual([]);
    expect(isStale(map, "m")).toBe(true);
  });
});
