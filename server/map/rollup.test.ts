import { describe, expect, test } from "bun:test";
import { emptyMap, type MapState, type Node } from "./fold";
import { formatRollup, rollup } from "./rollup";

function card(map: MapState, id: string, parent: string | undefined, extra: Partial<Node> = {}) {
  map.nodes.set(id, {
    id,
    kind: "card",
    title: id,
    why: "",
    body: "",
    status: "decided",
    ghost: false,
    ...(parent === undefined ? {} : { parent }),
    ...extra,
  });
}

describe("rollup", () => {
  test("counts the cards below a card by status, not the card itself", () => {
    const map = emptyMap();
    card(map, "what", undefined);
    card(map, "a", "what");
    card(map, "b", "what");
    card(map, "c", "what", { status: "open" });
    expect(rollup(map, "what")).toEqual({
      cards: 3,
      open: 1,
      proto: 0,
      decided: 2,
      unchallenged: 0,
      stale: 0,
      postponed: 0,
      paused: 0,
    });
  });

  test("counts the whole subtree, proto cards, and only unchallenged cards the person decides", () => {
    const map = emptyMap();
    card(map, "what", undefined);
    card(map, "a", "what", { who: "you", unchallenged: "none weighed" });
    card(map, "b", "a", { who: "me", unchallenged: "none weighed" });
    card(map, "c", "a", { status: "proto" });
    card(map, "d", "b", { who: "you" });
    const r = rollup(map, "what");
    expect(r).toEqual({
      cards: 4,
      open: 0,
      proto: 1,
      decided: 3,
      unchallenged: 1,
      stale: 0,
      postponed: 0,
      paused: 0,
    });
    expect(rollup(map, "b").cards).toBe(1);
    expect(formatRollup(r)).toBe("4 cards: 1 proto, 3 decided; 1 unchallenged");
  });

  test("the line leaves out every zero count after the card count", () => {
    const zero = {
      cards: 0,
      open: 0,
      proto: 0,
      decided: 0,
      unchallenged: 0,
      stale: 0,
      postponed: 0,
      paused: 0,
    };
    expect(formatRollup(zero)).toBe("0 cards");
    expect(formatRollup({ ...zero, cards: 2, open: 2, stale: 1 })).toBe("2 cards: 2 open; 1 stale");
  });

  test("leaves out ghosts, options and cycles", () => {
    const map = emptyMap();
    card(map, "what", undefined);
    card(map, "a", "what", { ghost: true });
    card(map, "g", "a", { ghost: true });
    map.nodes.set("o", {
      id: "o",
      kind: "option",
      title: "o",
      why: "",
      body: "",
      status: "open",
      ghost: false,
    });
    card(map, "x", "y");
    card(map, "y", "x");
    expect(rollup(map, "what").cards).toBe(0);
    expect(rollup(map, "x").cards).toBe(1);
    expect(rollup(map, "nope").cards).toBe(0);
  });
});
