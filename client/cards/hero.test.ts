import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { ActionsHost, Hero, type HeroProps } from "./hero";

const props = (extra: Partial<HeroProps> = {}): HeroProps => ({
  box: { kind: "card", edge: "decided" },
  icon: "decided",
  id: "a",
  kind: "card",
  status: "decided",
  stale: false,
  postponed: false,
  paused: false,
  proposed: false,
  unchallenged: false,
  who: "I decide",
  depth: 1,
  titleHtml: "A",
  whyHtml: "<p>why</p>",
  bodyHtml: "",
  ...extra,
});

const hero = (extra: Partial<HeroProps> = {}) => bothHtml(createElement(Hero, props(extra)));

test("the hero opens with the tags, then the title behind its icon, the why and the body", () => {
  const { dom, server } = hero({ bodyHtml: "<p>body</p>" });
  expect(dom).toBe(server);
  const order = [
    'data-tag="id"',
    'data-tag="kind"',
    'data-tag="status"',
    "<h1",
    'data-part="why"',
    'data-part="body"',
  ];
  const at = order.map((part) => server.indexOf(part));
  expect(at).toEqual([...at].sort((x, y) => x - y));
  expect(at.every((i) => i >= 0)).toBe(true);
  expect(server.indexOf('data-icon="decided"')).toBeLessThan(server.indexOf(">A<"));
});

test("a stale decided card shows the green icon, the word stale and the red tint", () => {
  const { server } = hero({ box: { kind: "card", edge: "decided", stale: true }, stale: true });
  expect(server).toContain("text-status-decided");
  expect(server).toMatch(/data-tag="stale"[^>]*>stale</);
  expect(server).toContain("bg-mark-stale-bg");
});

test("each mark is a word, and a paused or postponed card explains that the work waits", () => {
  const { server } = hero({
    postponed: true,
    paused: true,
    proposed: true,
    unchallenged: true,
    who: "you decide",
  });
  for (const word of ["postponed", "paused", "proposed", "no option weighed", "you decide"]) {
    expect(server).toContain(word);
  }
  expect(server).toContain("The work waits; the content still holds.");
});

test("a pending removal draws its proposed tag in red", () => {
  const { server } = hero({
    box: { kind: "card", edge: "open", pending: "removal" },
    proposed: true,
  });
  expect(server).toContain("text-mark-removal");
});

test("the title shrinks with depth, and the body is left out when empty", () => {
  expect(hero({ depth: 0 }).server).toContain("text-lg");
  expect(hero({ depth: 2 }).server).toContain("text-[15px]");
  expect(hero().server).not.toContain('data-part="body"');
});

test("the actions host and the counts sit in the hero when given", () => {
  const { server } = hero({
    actions: createElement(ActionsHost, { attrs: { "data-island": "card-actions" } }),
    counts: createElement("p", { "data-part": "counts" }),
  });
  expect(server).toContain('<div data-island="card-actions"></div>');
  expect(server).toContain('data-part="counts"');
});
