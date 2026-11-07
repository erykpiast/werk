import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { KillRow, type KillRowProps, KillSection } from "./kill-row";

const row = (extra: Partial<KillRowProps> = {}): KillRowProps => ({
  state: "unmonitored",
  ring: "unmonitored",
  stateChip: "unmonitored",
  trigger: "manual test",
  text: "Try it",
  ...extra,
});

test("a row has two lines: ring, state chip and trigger chip, then the criterion in words", () => {
  const { dom, server } = bothHtml(createElement(KillRow, row()));
  expect(dom).toBe(server);
  expect(server.indexOf('data-line="1"')).toBeLessThan(server.indexOf('data-line="2"'));
  expect(server.indexOf("data-mark")).toBeLessThan(server.indexOf("state-chip"));
  expect(server.indexOf("state-chip")).toBeLessThan(server.indexOf("trigger-chip"));
  expect(server).toContain("Try it");
});

test("a metric row lists its fields, and a fallback is a link on the right", () => {
  const { server } = bothHtml(
    createElement(
      KillRow,
      row({
        fields: [{ label: "source", value: "db" }],
        detail: "the check failed",
        fallback: { href: "/map/a%3Aopt0", titleHtml: "<code>x</code>", titleText: "x opt" },
      }),
    ),
  );
  expect(server).toContain("source");
  expect(server).toContain("db");
  expect(server).toContain("the check failed");
  expect(server).toContain('href="/map/a%3Aopt0"');
  expect(server).toContain("ml-auto");
  expect(server).toContain('title="falls back to x opt"');
});

test("a fired row is red and an unmonitored one grey", () => {
  const fired = bothHtml(createElement(KillRow, row({ state: "fired", stateChip: "fired" })));
  expect(fired.server).toContain("bg-mark-stale-bg");
  expect(fired.server).toContain("text-mark-stale");
  expect(bothHtml(createElement(KillRow, row())).server).toContain("text-mark-postponed");
});

test("a row with no criterion has no ring or state chip, and a dashed one has a dashed border", () => {
  const { server } = bothHtml(
    createElement(KillRow, {
      state: "suggested",
      trigger: "no criterion",
      text: "No kill criterion is recorded yet.",
      dashed: true,
    }),
  );
  expect(server).not.toContain("data-mark");
  expect(server).not.toContain("state-chip");
  expect(server).toContain("data-dashed");
  expect(server).toContain("border-dashed");
});

test("the section gives the heading over the rows", () => {
  const { dom, server } = bothHtml(createElement(KillSection, { rows: [row(), row()] }));
  expect(dom).toBe(server);
  expect(server).toContain("Kill criteria");
  expect(server.match(/data-part="kill-row"/g)).toHaveLength(2);
});
