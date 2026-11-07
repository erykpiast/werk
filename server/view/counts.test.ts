import { expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard, reopen } from "../../test/map-build";
import { renderCounts } from "./counts";

test("a card with no children shows no counts and no bar", () => {
  expect(renderCounts(buildMap(openCard("a")), "a")).toBe("");
});

test("the count line names the scope, the total and each non-zero number with its word", () => {
  const map = buildMap([
    ...decidedCard("a"),
    ...openCard("b"),
    ...decidedCard("c"),
    dependsOn("c", "a"),
    reopen("a"),
  ]);
  const html = renderCounts(map, "what");
  expect(html).toContain("this card and everything below it");
  expect(html).toContain("3 cards");
  expect(html).toContain("2 open");
  expect(html).toContain("1 decided");
  expect(html).toContain("1 stale");
  expect(html).not.toContain("proto");
  expect(html).not.toContain("postponed");
});

test("the bar gives each status its width and hatches a postponed card's width", () => {
  const map = buildMap([...decidedCard("a"), ...decidedCard("b"), reopen("b", "postponed")]);
  const html = renderCounts(map, "what");
  expect(html).toMatch(/data-seg="decided"[^>]*style="width:50.00%"/);
  expect(html).toMatch(/data-seg="postponed"[^>]*style="width:50.00%"/);
  expect(html).not.toContain('data-seg="open"');
  expect(html).toContain("1 postponed");
  expect(html.match(/1 card[ s]/g)).toBeNull();
});

test("a total of one reads as one card", () => {
  const html = renderCounts(buildMap(openCard("a")), "what");
  expect(html).toContain(">1 card<");
});
