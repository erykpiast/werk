import { expect, test } from "bun:test";
import { buildMap, openCard } from "../../test/map-build";
import { renderActions } from "./actions";

const html = (map: ReturnType<typeof buildMap>, id: string) =>
  renderActions(map, map.nodes.get(id) as never);

const tree = () =>
  buildMap([...openCard("a"), ...openCard("b", "a"), ...openCard("c", "b"), ...openCard("d", "a")]);

test("a real card with children offers the remove, with its direct and total counts and its parent", () => {
  const out = html(tree(), "a");
  expect(out).toContain('data-island="card-actions" data-card="a"');
  expect(out).toContain('data-remove="card" data-children="2" data-subtree="4"');
  expect(out).toContain('data-parent="what" data-parent-title="W"');
  expect(out).not.toContain("data-accept");
});

test("a card with no children counts none, and the top card has no remove", () => {
  expect(html(tree(), "c")).toContain('data-children="0" data-subtree="1"');
  expect(html(tree(), "what")).toBe("");
});

test("a ghost offers the accept and no remove", () => {
  const map = buildMap([
    { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "what" },
  ]);
  const out = html(map, "g");
  expect(out).toContain('data-accept="ghost"');
  expect(out).not.toContain("data-remove");
});

test("a real card with a pending change or removal offers the accept beside the remove", () => {
  const map = tree();
  (map.nodes.get("b") as { pending?: unknown }).pending = { title: "B2" };
  (map.nodes.get("d") as { pending?: unknown }).pending = { removal: { reparent: false } };
  expect(html(map, "b")).toContain('data-accept="change"');
  expect(html(map, "b")).toContain('data-remove="card"');
  expect(html(map, "d")).toContain('data-accept="removal"');
});

test("a real option offers the remove, and a source offers nothing", () => {
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "a:opt0", kind: "option", title: "O", why: "w", whyNot: "n" },
    { type: "accepted", id: "a:opt0" },
    { type: "added", id: "s", kind: "source", title: "S", why: "w", url: "u", finding: "f" },
    { type: "accepted", id: "s" },
  ]);
  expect(html(map, "a:opt0")).toContain('data-remove="option" data-children="0" data-subtree="1"');
  expect(html(map, "s")).toBe("");
});
