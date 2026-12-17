// ui-board/15 step 15.3: the running pass is selected first and a live refresh keeps the person's selection.
import { assert, browser, buildEnd, buildStart, check, hoursAgo, pipeline, planAt, record, tabs, ticketUrl, withServer } from "./pass-tabs-lib";

check("15.3", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "A live build", [], hoursAgo(9));
      p.append(
        { type: "ticket_moved", id: "app/1", to: "building", at: hoursAgo(2) },
        buildStart("lv1", "app/1", hoursAgo(2)),
        record("lv1", 1, "red", hoursAgo(1.5)),
        record("lv1", 2, "red", hoursAgo(1)),
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const all = await tabs(page);
      const selected = async () => (await page.locator('[data-part="pass-tab"][aria-selected="true"]').allInnerTexts()).map((t) => t.trim());
      assert(JSON.stringify(await selected()) === JSON.stringify(["1 - 3"]), `running tab selected first: ${JSON.stringify(await selected())} of ${JSON.stringify(await all.allInnerTexts())}`);
      await page.locator('[data-part="pass-tab"][data-pass="1 - 1"]').click();
      assert(JSON.stringify(await selected()) === JSON.stringify(["1 - 1"]), `1 - 1 selected after the click: ${JSON.stringify(await selected())}`);
      // New activity on the running pass: a step in the pipeline log and a board event, then a live read.
      const read = page.waitForResponse((r) => r.url().includes("/api/ticket/"), { timeout: 20000 });
      pipeline(p, { type: "step_started", run: "lv1", stepId: "lv1-p3-builder", step: "builder", pass: 3, at: new Date().toISOString() });
      p.append({ type: "session_started", session: "lvs", pid: process.pid, log: "sessions/lvs.jsonl", ticket: "app/1" });
      await read;
      await page.waitForTimeout(500);
      assert(JSON.stringify(await selected()) === JSON.stringify(["1 - 1"]), `1 - 1 still selected after the refresh: ${JSON.stringify(await selected())}`);
      assert((await page.locator('[data-part="pass-tab"][data-pass="1 - 1"]').getAttribute("aria-selected")) === "true", "page still shows pass 1 - 1");
      void buildEnd;
    });
  } finally {
    await b.close();
  }
});
