import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { Tile, type TileProps, TileSection } from "./tile";

const props = (extra: Partial<TileProps> = {}): TileProps => ({
  href: "/map/a",
  box: { kind: "card", edge: "decided" },
  icon: "decided",
  id: "a",
  titleHtml: "Use <code>x</code>",
  titleText: "Use `x`",
  whyHtml: "A reason",
  below: 2,
  evidence: 1,
  who: "I decide",
  unchallenged: false,
  marks: [],
  ...extra,
});

test("the DOM and the static string give the same markup for a tile", () => {
  const { dom, server } = bothHtml(createElement(Tile, props()));
  expect(dom).toBe(server);
  expect(server).toContain('href="/map/a"');
  expect(server).toContain("2 below");
  expect(server).toContain("1 evidence");
  expect(server).toContain("I decide");
  expect(server).toContain("<code>x</code>");
});

test("a tile with a 200-character title stays on one line, with the full title in its attribute", () => {
  const long = "w".repeat(200);
  const { server } = bothHtml(createElement(Tile, props({ titleHtml: long, titleText: long })));
  expect(server).toContain(`title="${long}"`);
  expect(server).toContain("min-w-0 truncate");
});

test("a tile shows its marks as words and holds no link inside the link", () => {
  const { server } = bothHtml(
    createElement(Tile, props({ marks: ["stale", "paused", "proposed", "postponed"] })),
  );
  expect(server.match(/data-part="mark"/g)).toHaveLength(4);
  expect(server.match(/<a /g)).toHaveLength(1);
  expect(server).toContain("text-mark-stale");
});

test("a tile section gives its heading over one tile for each card", () => {
  const { dom, server } = bothHtml(
    createElement(TileSection, {
      part: "sub-cards",
      heading: "Sub-cards (2)",
      tiles: [props(), props({ id: "b", href: "/map/b" })],
    }),
  );
  expect(dom).toBe(server);
  expect(server).toContain("Sub-cards (2)");
  expect(server.match(/class="[^"]*\btile\b/g)).toHaveLength(2);
});
