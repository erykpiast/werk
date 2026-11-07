import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { MarkSection } from "./mark-explain";

test("a target with a reopen shows its reason, date and why; one without links the trace", () => {
  const { dom, server } = bothHtml(
    createElement(MarkSection, {
      targets: [
        {
          id: "s",
          href: "/map/s",
          reads: "stale",
          change: { reason: "invalidated", date: "2026-10-10", whyHtml: "Charging moves." },
        },
        { id: "t", href: "/map/t", reads: "postponed" },
      ],
      traces: [{ kind: "stale", text: "STALE from #s" }],
    }),
  );
  expect(dom).toBe(server);
  expect(server).toContain("reopened as invalidated, 2026-10-10");
  expect(server).toContain("Charging moves.");
  expect(server).toContain(" reads postponed; it was not reopened directly.");
  expect(server).toContain("Trace the chain");
  expect(server).toContain('data-mark="stale"');
});

test("a reopen with no why shows no colon", () => {
  const html = bothHtml(
    createElement(MarkSection, {
      targets: [
        {
          id: "s",
          href: "/map/s",
          reads: "stale",
          change: { reason: "postponed", date: "d", whyHtml: "" },
        },
      ],
      traces: [],
    }),
  ).server;
  expect(html).not.toContain(": ");
  expect(html).not.toContain("<pre");
});
