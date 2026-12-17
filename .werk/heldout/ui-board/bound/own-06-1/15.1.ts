// ui-board/15 step 15.1: two builds show as one flat row of tabs 1 - 1, 1 - 2, 2 - 1 with a gap before 2 - 1.
import { assert, browser, buildEnd, buildStart, check, hoursAgo, planAt, record, tabs, ticketUrl, withServer } from "./pass-tabs-lib";

check("15.1", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "Two builds", [], hoursAgo(9));
      p.append(
        { type: "ticket_moved", id: "app/1", to: "building", at: hoursAgo(8) },
        buildStart("tb1", "app/1", hoursAgo(8)),
        record("tb1", 1, "red", hoursAgo(7)),
        record("tb1", 2, "red", hoursAgo(6)),
        buildEnd("tb1", hoursAgo(5)),
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped", at: hoursAgo(4) },
        { type: "ticket_moved", id: "app/1", to: "building", actor: "you", at: hoursAgo(3) },
        buildStart("tb2", "app/1", hoursAgo(3)),
        record("tb2", 1, "red", hoursAgo(2)),
        buildEnd("tb2", hoursAgo(1)),
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped", at: hoursAgo(1) },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const all = await tabs(page);
      const labels = (await all.allInnerTexts()).map((t) => t.trim());
      assert(JSON.stringify(labels) === JSON.stringify(["1 - 1", "1 - 2", "2 - 1"]), `labels in order: ${JSON.stringify(labels)}`);
      assert(labels.every((l) => /^\d+ - \d+$/.test(l)), "no tab label holds a word");
      const m = await page.evaluate(() => {
        const r = (e: Element) => e.getBoundingClientRect();
        const t = [...document.querySelectorAll('[data-part="pass-tab"]')].map(r);
        const line = r(document.querySelector('[data-part="status-line"]') as Element);
        return {
          t: t.map((x) => ({ l: x.left, r: x.right, top: x.top })),
          lineBottom: line.bottom,
          lists: document.querySelectorAll('[role="tablist"]').length,
          nested: document.querySelectorAll('[role="tablist"] [role="tablist"], [role="tab"] [role="tab"]').length,
        };
      });
      assert(m.t.every((x) => x.top >= m.lineBottom - 1), `tabs below the status line: ${JSON.stringify(m)}`);
      assert(m.t.every((x) => Math.abs(x.top - (m.t[0]?.top ?? 0)) < 2), `one row: ${JSON.stringify(m.t)}`);
      assert(m.lists === 1 && m.nested === 0, `no second level: ${JSON.stringify(m)}`);
      const gapIn = (m.t[1]?.l ?? 0) - (m.t[0]?.r ?? 0);
      const gapOut = (m.t[2]?.l ?? 0) - (m.t[1]?.r ?? 0);
      assert(gapOut > gapIn + 2, `a small gap separates 1 - 2 from 2 - 1: in ${gapIn}, between builds ${gapOut}`);
    });
  } finally {
    await b.close();
  }
});
