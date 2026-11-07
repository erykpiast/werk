import { describe, expect, test } from "bun:test";
import {
  applyAll,
  buildMap,
  decideAgain,
  decidedCard,
  dependsOn,
  openCard,
  reopen,
} from "../../test/map-build";
import { failingBasis, waitingCards } from "./waiting";

function example() {
  return buildMap([...decidedCard("a"), ...decidedCard("b"), dependsOn("b", "a")]);
}

describe("waiting", () => {
  test("a card linked to a card after its reopen waits and carries no mark", () => {
    const map = example();
    applyAll(map, [reopen("a"), ...openCard("n"), dependsOn("n", "a")]);
    expect(waitingCards(map)).toEqual([{ card: "n", basis: ["a"] }]);
    expect(failingBasis(map, "n")).toEqual(["a"]);
  });

  test("a decided card never waits, and a stale card is marked, not waiting", () => {
    const map = example();
    applyAll(map, [reopen("a")]);
    expect(waitingCards(map)).toEqual([]);
  });

  test("a card on a stale basis waits, and a decided basis ends the wait", () => {
    const map = example();
    applyAll(map, [reopen("a"), decideAgain("a"), ...openCard("m"), dependsOn("m", "b")]);
    expect(waitingCards(map)).toEqual([{ card: "m", basis: ["b"] }]);
    expect(
      waitingCards(buildMap([...decidedCard("x"), ...openCard("y"), dependsOn("y", "x")])),
    ).toEqual([]);
  });

  test("a ghost and an unknown card do not wait", () => {
    const map = buildMap([
      { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "what" },
      ...decidedCard("x"),
    ]);
    expect(waitingCards(map)).toEqual([]);
    expect(failingBasis(map, "nope")).toEqual([]);
  });

  test("an open card under an open parent waits for the parent", () => {
    const map = buildMap([...openCard("p"), ...openCard("q", "p")]);
    expect(waitingCards(map)).toEqual([{ card: "q", basis: ["p"] }]);
  });
});
