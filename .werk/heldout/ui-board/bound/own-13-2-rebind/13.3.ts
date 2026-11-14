// ui-board/13 step 13.3: a done ticket is green and names its merge; a ready ticket is neutral.
import { assert, browser, check, hoursAgo, lineOf, planAt, ticketUrl, withServer } from "./line-lib";

check("13.3", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "The merged one", [], hoursAgo(9));
      planAt(p, "app/2", "The waiting one", [], hoursAgo(2));
      p.append(
        { type: "ticket_moved", id: "app/1", to: "building", at: hoursAgo(8) },
        { type: "ticket_moved", id: "app/1", to: "merging", at: hoursAgo(7) },
        { type: "ticket_merged", id: "app/1", commit: "abcdef0123456", base: "b0", red: [] },
        { type: "ticket_moved", id: "app/1", to: "done", at: hoursAgo(3) },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const d = await lineOf(page);
      assert(d.role === "done", `green colour role: ${d.role}`);
      assert(d.first.includes("abcdef0"), `first line names the merge commit: ${d.first}`);
      assert(/3 h/.test(d.second) && /done/i.test(d.second), `second line gives the time done (3 h): ${d.second}`);
      await page.goto(ticketUrl(url, "app/2"));
      await page.waitForFunction(() => document.querySelector('[data-ticket-view="app/2"]'), undefined, { timeout: 20000 });
      const r = await lineOf(page);
      assert(r.role === "neutral", `neutral colour role: ${r.role}`);
      assert(/ready/i.test(r.first), `first line says ready: ${r.first}`);
      assert(/2 h/.test(r.second) && /ready/i.test(r.second), `second line gives the time ready (2 h): ${r.second}`);
    });
  } finally {
    await b.close();
  }
});
