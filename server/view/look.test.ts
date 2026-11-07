import { expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard, reopen } from "../../test/map-build";
import { dot, lookAttrs, lookOf, ring, whoLabel } from "./look";

const state = () =>
  buildMap([...decidedCard("a"), ...decidedCard("b"), dependsOn("b", "a"), reopen("a")]);

test("a card whose basis was reopened is stale and reads its who label", () => {
  const map = state();
  const look = lookOf(map, map.nodes.get("b") as never);
  expect(look).toMatchObject({ stale: true, postponed: false, paused: false, who: "I decide" });
  expect(lookAttrs(map.nodes.get("b") as never, look)).toBe(
    'data-kind="card" data-edge="decided" data-stale',
  );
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
  expect(lookAttrs(map.nodes.get("m") as never, m)).toContain("data-striped");
});

test("a ghost carries only the proposed mark, and an option's edge is its kind", () => {
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "a" },
    { type: "added", id: "a:opt0", kind: "option", title: "O", why: "w", whyNot: "n" },
  ]);
  const ghost = map.nodes.get("g") as never;
  expect(lookOf(map, ghost).proposed).toBe(true);
  expect(lookAttrs(ghost, lookOf(map, ghost))).toContain("data-ghost");
  const option = map.nodes.get("a:opt0") as never;
  expect(lookAttrs(option, lookOf(map, option))).toContain('data-edge="option"');
});

test("the who label names who decides and adds the ring for an unchallenged card", () => {
  const base = { stale: false, postponed: false, paused: false, proposed: false };
  expect(whoLabel({ ...base, who: "you decide", unchallenged: true })).toBe(
    `<span data-part="who">you decide${ring("unchallenged")}</span>`,
  );
  expect(whoLabel({ ...base, who: "", unchallenged: false })).toBe("");
  expect(dot("open")).toContain('data-status="open"');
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
  expect(lookAttrs(a, lookOf(map, a))).toContain('data-pending="edit"');
  expect(lookAttrs(b, lookOf(map, b))).toContain('data-pending="removal"');
});
