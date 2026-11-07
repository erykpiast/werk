import { expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard, reopen } from "../../test/map-build";
import { renderHero } from "./hero";

const hero = (map: ReturnType<typeof buildMap>, id: string) =>
  renderHero(map, map.nodes.get(id) as never);

test("the tag row opens with a copyable id, then kind, status and who label", () => {
  const map = buildMap(decidedCard("a"));
  const html = hero(map, "a");
  expect(html).toContain('data-tag="id" data-copy="a"');
  expect(html.indexOf('data-tag="id"')).toBeLessThan(html.indexOf('data-tag="kind"'));
  expect(html.indexOf('data-tag="kind"')).toBeLessThan(html.indexOf('data-tag="status"'));
  expect(html).toContain("I decide");
});

test("a stale card shows the word stale, its tint and its status colour on the edge", () => {
  const map = buildMap([
    ...decidedCard("a"),
    ...decidedCard("b"),
    dependsOn("b", "a"),
    reopen("a"),
  ]);
  const html = hero(map, "b");
  expect(html).toContain('data-tag="stale">stale');
  expect(html).toContain('data-edge="decided" data-stale');
});

test("a postponed card and the card it pauses show their tags with the hover explanation", () => {
  const map = buildMap([
    ...decidedCard("p"),
    ...decidedCard("m"),
    dependsOn("m", "p"),
    reopen("p", "postponed"),
  ]);
  expect(hero(map, "p")).toContain(
    'data-tag="postponed" title="The work waits; the content still holds."',
  );
  expect(hero(map, "m")).toContain('data-tag="paused"');
  expect(hero(map, "m")).toContain("data-striped");
});

test("a proposed card and a card with no option weighed carry their words", () => {
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "a" },
    { type: "who_set", id: "a", who: "you" },
  ]);
  (map.nodes.get("a") as { unchallenged?: string }).unchallenged = "none";
  expect(hero(map, "g")).toContain('data-tag="proposed"');
  const html = hero(map, "a");
  expect(html).toContain("no option weighed");
  expect(html).toContain("you decide");
});

test("the title shrinks with depth to the third level and renders a backtick span as code", () => {
  const map = buildMap([
    { type: "added", id: "a", kind: "card", title: "Use `x` here", why: "w", parent: "what" },
    { type: "accepted", id: "a" },
    ...openCard("b", "a"),
    ...openCard("c", "b"),
    ...openCard("d", "c"),
  ]);
  expect(hero(map, "what")).toContain('<h1 data-depth="0">');
  expect(hero(map, "a")).toContain('<h1 data-depth="1">Use <code>x</code> here</h1>');
  expect(hero(map, "b")).toContain('data-depth="2"');
  expect(hero(map, "d")).toContain('data-depth="2"');
});

test("the body renders with live references, a boxed fence and a javascript link as text", () => {
  const map = buildMap([
    {
      type: "added",
      id: "a",
      kind: "card",
      title: "A",
      why: "w",
      parent: "what",
      body: "[c](javascript:x) #what\n\n```sh\nls\n```",
    },
    { type: "accepted", id: "a" },
  ]);
  const html = hero(map, "a");
  expect(html).toContain("[c](javascript:x)");
  expect(html).toContain('href="/v/map/what"');
  expect(html).toContain("<pre");
});

test("the counts sit under the body", () => {
  const map = buildMap([...openCard("a"), ...openCard("b", "a")]);
  expect(hero(map, "a")).toContain("this card and everything below it");
  expect(hero(map, "b")).not.toContain('data-part="counts"');
});
