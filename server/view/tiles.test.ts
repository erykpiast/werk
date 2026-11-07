import { expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard, reopen } from "../../test/map-build";
import { renderOptions, renderSubCards } from "./tiles";

test("a tile shows the title, an inline why line, the cards below and the evidence, and holds no nested link", () => {
  const map = buildMap([
    ...openCard("a"),
    {
      type: "added",
      id: "b",
      kind: "card",
      title: "B `x`",
      why: "See [l](https://x.test) and #what",
      parent: "a",
    },
    { type: "accepted", id: "b" },
    ...openCard("c", "b"),
    { type: "added", id: "s", kind: "source", title: "S", why: "w", finding: "f" },
    { type: "accepted", id: "s" },
    { type: "linked", from: "b", to: "s", link: "supported_by", why: "" },
  ]);
  const html = renderSubCards(map, "a");
  expect(html).toContain("Sub-cards (1)");
  expect(html).toContain("<code>x</code>");
  expect(html).toContain("1 below");
  expect(html).toContain("1 evidence");
  expect(html).toContain("#what");
  expect(html.match(/<a /g)).toHaveLength(1);
});

test("real sub-cards come first in log order and proposed ones last, with their count", () => {
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "g", kind: "card", title: "Ghost", why: "w", parent: "a" },
    ...openCard("z", "a"),
    ...openCard("y", "a"),
  ]);
  const html = renderSubCards(map, "a");
  expect(html).toContain("Sub-cards (3, 1 proposed)");
  const order = ["Z<", "Y<", "Ghost<"].map((t) => html.indexOf(`>${t}`));
  expect(order).toEqual([...order].sort((x, y) => x - y));
  expect(html).toContain("data-ghost");
  expect(html).toContain('data-part="mark">proposed');
});

test("a stale and a postponed tile carry their marks and who label", () => {
  const map = buildMap([
    ...decidedCard("a"),
    ...decidedCard("b", "a"),
    ...decidedCard("c", "a"),
    dependsOn("b", "c"),
    reopen("c", "postponed"),
    reopen("a"),
  ]);
  const html = renderSubCards(map, "a");
  expect(html).toContain("I decide");
  expect(html).toContain("data-striped");
  expect(html).toContain('data-part="mark">postponed');
  expect(html).toContain('data-part="mark">paused');
});

test("options use the same tile under their own heading, and a card without any has no section", () => {
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "a:opt0", kind: "option", title: "Opt", why: "because", whyNot: "n" },
    { type: "accepted", id: "a:opt0" },
    { type: "linked", from: "a:opt0", to: "a", link: "alternative_to", why: "" },
  ]);
  const html = renderOptions(map, "a");
  expect(html).toContain("Options (1)");
  expect(html).toContain('class="tile"');
  expect(html).toContain('data-edge="option"');
  expect(renderOptions(map, "what")).toBe("");
  expect(renderSubCards(map, "a:opt0")).toBe("");
});

test("the tile of a card with a pending change carries the proposed badge", () => {
  const map = buildMap([...openCard("a"), ...openCard("b", "a")]);
  (map.nodes.get("b") as { pending?: unknown }).pending = { title: "x" };
  const html = renderSubCards(map, "a");
  expect(html).toContain('data-pending="edit"');
  expect(html).toContain('data-part="mark">proposed');
});
