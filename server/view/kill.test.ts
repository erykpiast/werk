import { expect, test } from "bun:test";
import { buildMap, decidedCard, openCard } from "../../test/map-build";
import { renderKill } from "./kill";

const render = (events: Parameters<typeof buildMap>[0], id = "a") => {
  const map = buildMap(events);
  return renderKill(map, map.nodes.get(id) as never);
};

test("a card with two criteria shows two rows in recorded order, with neutral state chips", () => {
  const html = render([
    ...openCard("a"),
    { type: "killed", id: "a", form: "manual", text: "Try <it>" },
    { type: "killed", id: "a", form: "revisit" },
  ]);
  expect(html.match(/data-part="kill-row"/g)).toHaveLength(2);
  expect(html.indexOf("Try &lt;it&gt;")).toBeLessThan(html.indexOf("Revisit at any time"));
  expect(html).toMatch(/data-part="state-chip"[^>]*>unmonitored/);
  expect(html).toContain("manual test");
});

test("a metric row shows its fields, a no-metric row its reason and date", () => {
  const html = render([
    ...openCard("a"),
    {
      type: "killed",
      id: "a",
      form: "metric",
      source: "db",
      metric: "errors",
      threshold: "5",
      window: "7d",
      min_sample: "100",
    },
    {
      type: "killed",
      id: "a",
      form: "no-metric",
      reason: "slow",
      text: "proxy",
      review_date: "2027-01-01",
    },
  ]);
  for (const word of ["source", "errors", "threshold", "7d", "minimum sample", "100"]) {
    expect(html).toContain(word);
  }
  expect(html).toContain("review date");
  expect(html).toContain("2027-01-01");
});

test("a fallback shows as a link to the rejected option", () => {
  const html = render([
    ...openCard("a"),
    { type: "added", id: "a:opt0", kind: "option", title: "Other `x`", why: "w", whyNot: "n" },
    { type: "accepted", id: "a:opt0" },
    { type: "linked", from: "a:opt0", to: "a", link: "alternative_to", why: "" },
    { type: "killed", id: "a", form: "revisit", fallback: "a:opt0" },
  ]);
  expect(html).toContain('href="/map/a%3Aopt0"');
  expect(html).toContain("<code>x</code>");
});

test("a decided card with none shows the unchallenged ring and says nothing marks the revisit", () => {
  const map = buildMap(decidedCard("a"));
  const node = map.nodes.get("a") as { kill?: unknown };
  node.kill = undefined;
  const html = renderKill(map, node as never);
  expect(html).toContain('data-mark="unchallenged"');
  expect(html).toContain("Nothing marks when to revisit");
});

test("an open card with none shows one dashed row, and a node that is not a card shows no section", () => {
  const html = render(openCard("a"));
  expect(html.match(/data-dashed/g)).toHaveLength(1);
  const map = buildMap([
    ...openCard("a"),
    { type: "added", id: "a:opt0", kind: "option", title: "O", why: "w", whyNot: "n" },
    { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "a" },
  ]);
  expect(renderKill(map, map.nodes.get("a:opt0") as never)).toBe("");
  expect(renderKill(map, map.nodes.get("g") as never)).toBe("");
});
