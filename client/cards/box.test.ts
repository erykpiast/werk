import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { Box, type BoxProps } from "./box";

const box = (props: Partial<BoxProps> = {}) =>
  bothHtml(createElement(Box, { kind: "card", edge: "open", ...props }, "x"));

test("a plain box has a hairline border and no tint", () => {
  const { dom, server } = box();
  expect(dom).toBe(server);
  expect(server).toContain('data-kind="card" data-edge="open"');
  expect(server).not.toContain("bg-mark");
});

test("a stale box is tinted red, and the status stays on the edge attribute", () => {
  const { server } = box({ edge: "decided", stale: true });
  expect(server).toContain("bg-mark-stale-bg");
  expect(server).toContain('data-edge="decided" data-stale=""');
});

test("a postponed or paused box has the grey stripes", () => {
  const { server } = box({ striped: true });
  expect(server).toContain("repeating-linear-gradient");
  expect(server).toContain("data-striped");
});

test("a proposal is blue all over, an edit has a blue border, a removal is red", () => {
  expect(box({ ghost: true }).server).toContain("bg-mark-proposed-bg");
  expect(box({ pending: "edit" }).server).toContain('data-pending="edit"');
  expect(box({ pending: "edit" }).server).not.toContain("bg-mark-proposed-bg");
  expect(box({ pending: "removal" }).server).toContain("bg-mark-removal-bg");
});

test("a box can be a link or a header, and carries a part name", () => {
  const link = bothHtml(
    createElement(Box, { as: "a", href: "/map/x", kind: "card", edge: "open" }),
  );
  expect(link.server).toMatch(/^<a [^>]*href="\/map\/x"/);
  expect(link.dom).toBe(link.server);
  const header = box({ as: "header", part: "hero", className: "mb-4" }).server;
  expect(header).toMatch(/^<header /);
  expect(header).toContain('data-part="hero"');
  expect(header).toContain("mb-4");
});
