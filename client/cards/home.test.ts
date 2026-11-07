import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { Home, type HomeColumnProps } from "./home";
import type { TileProps } from "./tile";

const tile: TileProps = {
  href: "/map/a",
  box: { kind: "card", edge: "decided" },
  icon: "decided",
  id: "a",
  titleHtml: "A",
  titleText: "A",
  whyHtml: "w",
  below: 0,
  evidence: 0,
  who: "",
  unchallenged: false,
  marks: [],
};

const full: HomeColumnProps = {
  root: "what",
  card: {
    box: { kind: "card", edge: "decided" },
    icon: "decided",
    href: "/map/what",
    titleHtml: "Requirements",
    titleText: "Requirements",
    whyHtml: "<p>why</p>",
    cards: 1,
  },
  tiles: [tile],
};

test("the home is two equal columns, each a box over tiles", () => {
  const { dom, server } = bothHtml(
    createElement(Home, { columns: [full, { ...full, root: "how", tiles: [] }] }),
  );
  expect(dom).toBe(server);
  expect(server).toContain("grid-cols-2");
  expect(server).toContain('data-root="what"');
  expect(server).toContain('data-root="how"');
  expect(server).toContain("1 card<");
  expect(server).toContain('data-part="root"');
  expect(server.match(/data-part="tiles"/g)).toHaveLength(1);
});

test("a column with no card shows only that it is empty", () => {
  const html = bothHtml(createElement(Home, { columns: [{ root: "how", tiles: [] }] })).server;
  expect(html).toContain("No how card yet.");
  expect(html).not.toContain('data-part="root"');
});

test("a column counts cards in the plural", () => {
  const card = { ...full.card, cards: 3 } as NonNullable<HomeColumnProps["card"]>;
  expect(bothHtml(createElement(Home, { columns: [{ ...full, card }] })).server).toContain(
    "3 cards<",
  );
});

test("a top card with no children says what to do next, and one with children does not", () => {
  const empty = bothHtml(createElement(Home, { columns: [{ ...full, tiles: [] }] }));
  expect(empty.dom).toBe(empty.server);
  expect(empty.server).toContain('data-part="empty-children"');
  expect(empty.server).toContain("Ask the agent in the chat");
  expect(bothHtml(createElement(Home, { columns: [full] })).server).not.toContain("empty-children");
  expect(
    bothHtml(createElement(Home, { columns: [{ root: "how", tiles: [] }] })).server,
  ).not.toContain("empty-children");
});
