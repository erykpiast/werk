import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { CountLine, Counts, RollupBar } from "./count-line";

test("the bar gives each part its width, and a postponed width is hatched", () => {
  // The DOM serializes an inline style its own way, so only the server string is compared.
  const { server } = bothHtml(
    createElement(RollupBar, {
      segments: [
        { name: "decided", width: 50 },
        { name: "postponed", width: 25 },
        { name: "open", width: 25 },
      ],
    }),
  );
  expect(server).toContain('style="width:50.00%"');
  expect(server).toContain("bg-status-decided");
  expect(server).toContain("repeating-linear-gradient");
});

test("the count line names the scope and the total, then a dot or a ring with each word", () => {
  const items = [
    { shape: "dot" as const, name: "open", count: 2 },
    { shape: "ring" as const, name: "stale", count: 1 },
  ];
  const { dom, server } = bothHtml(createElement(CountLine, { total: 3, items }));
  expect(dom).toBe(server);
  expect(server).toContain("this card and everything below it");
  expect(server).toContain(">3 cards<");
  expect(server).toContain('data-status="open"');
  expect(server).toContain("2 open");
  expect(server).toContain('data-mark="stale"');
  expect(server).toContain("1 stale");
  expect(bothHtml(createElement(CountLine, { total: 1, items: [] })).server).toContain(">1 card<");
});

test("the counts hold the bar over the line", () => {
  const { server } = bothHtml(
    createElement(Counts, { segments: [{ name: "open", width: 100 }], total: 1, items: [] }),
  );
  expect(server.indexOf('data-part="bar"')).toBeLessThan(server.indexOf('data-part="count"'));
});
