import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { Dot, Ring, WhoLabel } from "./marks";

test("a dot is a filled shape in its status role, a ring a hollow shape in its mark role", () => {
  const dot = bothHtml(createElement(Dot, { status: "decided" }));
  expect(dot.dom).toBe(dot.server);
  expect(dot.server).toContain("bg-status-decided");
  expect(bothHtml(createElement(Dot, { status: "other" })).server).toContain("bg-muted");
  const ring = bothHtml(createElement(Ring, { mark: "stale" }));
  expect(ring.dom).toBe(ring.server);
  expect(ring.server).toContain("border-mark-stale");
  expect(bothHtml(createElement(Ring, { mark: "other" })).server).toContain("border-muted");
});

test("the who label has the unchallenged ring beside it, and nothing shows when nobody decides", () => {
  const html = bothHtml(createElement(WhoLabel, { who: "you decide", unchallenged: true }));
  expect(html.dom).toBe(html.server);
  expect(html.server).toContain("you decide");
  expect(html.server).toContain('data-mark="unchallenged"');
  const plain = bothHtml(createElement(WhoLabel, { who: "I decide", unchallenged: false }));
  expect(plain.server).not.toContain("data-mark");
  expect(bothHtml(createElement(WhoLabel, { who: "", unchallenged: false })).server).toBe("");
  expect(bothHtml(createElement(WhoLabel, { who: "", unchallenged: true })).server).toContain(
    "data-mark",
  );
});
