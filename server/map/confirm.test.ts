import { describe, expect, test } from "bun:test";
import {
  applyAll,
  buildMap,
  confirm,
  decideAgain,
  decidedCard,
  dependsOn,
  reopen,
} from "../../test/map-build";
import { confirmRefusal } from "./confirm";

/** The confirm worked example, built with reopens: C depends on B and on D, B depends on A. */
function example() {
  return buildMap([
    ...decidedCard("a"),
    ...decidedCard("b"),
    dependsOn("b", "a"),
    ...decidedCard("d"),
    ...decidedCard("c"),
    dependsOn("c", "b", "c shows the seat count of b"),
    dependsOn("c", "d", "c prints the currency of d"),
    reopen("b", "invalidated", "Seats are counted by month."),
    decideAgain("b"),
  ]);
}

describe("confirmRefusal", () => {
  test("a list that leaves out an older link names it with its reason and prints the full command", () => {
    const refusal = confirmRefusal(example(), "c", ["b"]);
    expect(refusal).toContain("link not confirmed: #c -> #d: c prints the currency of d");
    expect(refusal).toContain("fix: werk rederive c --confirm b,d");
  });

  test("a list with every older link passes", () => {
    expect(confirmRefusal(example(), "c", ["b", "d"])).toBeUndefined();
  });

  test("a target with no link from the card is refused", () => {
    const refusal = confirmRefusal(example(), "c", ["b", "d", "a"]);
    expect(refusal).toContain("#a is not a depends_on target of #c");
    expect(refusal).toContain("--confirm b,d");
  });

  test("a link made after the mark needs no entry", () => {
    const map = example();
    applyAll(map, [...decidedCard("e"), dependsOn("c", "e")]);
    expect(confirmRefusal(map, "c", ["b", "d"])).toBeUndefined();
  });

  test("a confirm fails while the basis does not hold", () => {
    const map = example();
    applyAll(map, [reopen("b", "rejected")]);
    const refusal = confirmRefusal(map, "c", ["b", "d"]);
    expect(refusal).toContain("the basis does not hold: #b is open");
    expect(refusal).toContain("1 problem");
  });

  test("a card with no mark and an unknown card are refused", () => {
    expect(confirmRefusal(example(), "d", [])).toContain("no stale mark");
    expect(confirmRefusal(example(), "nope", [])).toContain("unknown node");
  });

  test("a confirmed card clears", () => {
    const map = example();
    applyAll(map, [confirm("c", ["b", "d"])]);
    expect(confirmRefusal(map, "c", ["b", "d"])).toContain("no stale mark");
  });
});
