import { expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard, reopen } from "../../test/map-build";
import { boxOf, iconOf, lookOf } from "./look";

const state = () =>
  buildMap([...decidedCard("a"), ...decidedCard("b"), dependsOn("b", "a"), reopen("a")]);

test("a card whose basis was reopened is stale and reads its who label", () => {
  const map = state();
  const look = lookOf(map, map.nodes.get("b") as never);
  expect(look).toMatchObject({ stale: true, postponed: false, paused: false, who: "I decide" });
  expect(boxOf(map.nodes.get("b") as never, look)).toMatchObject({
    kind: "card",
    edge: "decided",
    stale: true,
    striped: false,
  });
  expect(iconOf(map.nodes.get("b") as never)).toBe("decided");
});

test("a postponed card is postponed and the card below it is paused, both striped", () => {
  const map = buildMap([
    ...decidedCard("p"),
    ...decidedCard("m"),
    dependsOn("m", "p"),
    reopen("p", "postponed"),
  ]);
  const p = lookOf(map, map.nodes.get("p") as never);
  const m = lookOf(map, map.nodes.get("m") as never);
  expect([p.postponed, p.paused, m.postponed, m.paused]).toEqual([true, false, false, true]);
  expect(boxOf(map.nodes.get("m") as never, m).striped).toBe(true);
});

test("a ghost carries only the proposed mark, and an option's edge is its kind", () => {
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "a" },
    { type: "added", id: "a:opt0", kind: "option", title: "O", why: "w", whyNot: "n" },
  ]);
  const ghost = map.nodes.get("g") as never;
  expect(lookOf(map, ghost).proposed).toBe(true);
  expect(boxOf(ghost, lookOf(map, ghost)).ghost).toBe(true);
  const option = map.nodes.get("a:opt0") as never;
  expect(boxOf(option, lookOf(map, option)).edge).toBe("option");
  expect(iconOf(option)).toBe("option");
});

test("a card the person decides with a stated no-option reason is unchallenged", () => {
  const map = buildMap([...openCard("a"), { type: "who_set", id: "a", who: "you" }]);
  const node = map.nodes.get("a") as { unchallenged?: string };
  node.unchallenged = "no option";
  expect(lookOf(map, node as never)).toMatchObject({ unchallenged: true, who: "you decide" });
});

test("a real card with a staged change carries the pending attribute, a removal apart from an edit", () => {
  const map = buildMap([...openCard("a"), ...openCard("b")]);
  (map.nodes.get("a") as { pending?: unknown }).pending = { title: "x" };
  (map.nodes.get("b") as { pending?: unknown }).pending = { removal: { reparent: false } };
  const a = map.nodes.get("a") as never;
  const b = map.nodes.get("b") as never;
  expect(boxOf(a, lookOf(map, a)).pending).toBe("edit");
  expect(boxOf(b, lookOf(map, b)).pending).toBe("removal");
});
