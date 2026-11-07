import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { LinkRow, type LinkRowProps, LinkSection } from "./link-row";

const props = (extra: Partial<LinkRowProps> = {}): LinkRowProps => ({
  href: "/map/s",
  id: "s",
  titleHtml: "We bill per seat",
  held: false,
  detail: { kind: "reason", html: "Counts seats" },
  ...extra,
});

test("a row shows the other card's id, its title and the reason, and the reason wraps", () => {
  const { dom, server } = bothHtml(createElement(LinkRow, props()));
  expect(dom).toBe(server);
  expect(server).toContain('href="/map/s"');
  expect(server).toContain("#s");
  expect(server).toContain("We bill per seat");
  expect(server).toMatch(/data-part="reason"[^>]*break-words[^>]*>Counts seats/);
  expect(server).not.toContain("data-held");
});

test("a held link carries a pending mark and a dashed blue border", () => {
  const html = bothHtml(createElement(LinkRow, props({ held: true }))).server;
  expect(html).toContain("data-held");
  expect(html).toContain('data-part="pending"');
  expect(html).toContain("border-mark-proposed");
});

test("a changed reason shows the old one struck and the new one marked", () => {
  const html = bothHtml(
    createElement(LinkRow, props({ detail: { kind: "pending", old: "a", next: "b" } })),
  ).server;
  expect(html).toContain("data-pending-reason");
  expect(html).toMatch(/<del[^>]*>a<\/del><ins[^>]*>b<\/ins>/);
});

test("an evidence row shows the node's own text, and a row with no detail shows none", () => {
  const evidence = bothHtml(
    createElement(LinkRow, props({ detail: { kind: "evidence", text: "A finding" } })),
  ).server;
  expect(evidence).toContain('data-part="evidence-text"');
  expect(evidence).toContain("A finding");
  const bare = bothHtml(createElement(LinkRow, props({ detail: undefined }))).server;
  expect(bare).not.toContain('data-part="reason"');
});

test("a section is a heading over its rows", () => {
  const html = bothHtml(
    createElement(LinkSection, { part: "depends-on", heading: "Depends on", rows: [props()] }),
  ).server;
  expect(html).toContain('data-part="depends-on"');
  expect(html).toContain(">Depends on</h2>");
});
