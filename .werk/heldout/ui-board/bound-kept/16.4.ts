// ui-board/16 step 16.4: a building ticket shows a live log above the tabs that follows new lines while the tab and open details stay.
import { appendFileSync } from "node:fs";
import { assert, browser, check, detailFile, pass, pipeline, startBuild, stepEvents, until, ticketUrl, withServer } from "./box-lib";
import { sessionFile, sessionLine, sessionPath } from "./plan-drawer-lib";

check("16.4", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      startBuild(p, "xb4");
      const out = detailFile(p, "xb4-test.log", "(fail) live > breaks [1ms]\n");
      sessionFile(p, "lsx", sessionLine("live first"));
      pipeline(p, ...stepEvents({ run: "xb4", pass: 1, step: "check test", from: 0, to: 4, result: "red", gate: "test", cause: "code", detail: out }));
      p.append(
        pass("xb4", 1, { result: "red", gate: { kind: "check", name: "test" }, class: "code" }),
        { type: "session_started", session: "lsx", pid: process.pid, log: "sessions/lsx.jsonl", ticket: "app/1" },
      );
      pipeline(p, { type: "step_started", run: "xb4", stepId: "xb4-p2-builder", step: "builder", pass: 2, at: new Date().toISOString() });
      const page = await b.newPage({ viewport: { width: 1500, height: 1000 } });
      await page.goto(ticketUrl(url, "app/1"));
      const lines = page.locator('[data-part="live-log-line"]');
      await lines.first().waitFor({ timeout: 20000 });
      const selected = async () => (await page.locator('[data-part="pass-tab"][aria-selected="true"]').allInnerTexts()).map((t) => t.trim());
      assert(JSON.stringify(await selected()) === JSON.stringify(["1 - 2"]), `running tab selected: ${JSON.stringify(await selected())}`);
      const logBox = await page.locator('[data-part="live-log"]').boundingBox();
      const tabBox = await page.locator('[data-part="pass-tabs"]').boundingBox();
      assert(logBox && tabBox && logBox.y + logBox.height <= tabBox.y + 1, `log above tabs: ${JSON.stringify({ logBox, tabBox })}`);
      assert((await lines.count()) === 1 && (await lines.first().innerText()).includes("live first"), "first line shown");
      // Open details of a box of the running pass: pick the earlier pass's red box via its own tab, then come back is not needed; open it on the running pass.
      await page.locator('[data-part="box"]').first().waitFor({ timeout: 20000 });
      await page.locator('[data-part="box"]').first().click();
      await page.locator('[data-part="step-details"]').waitFor({ timeout: 20000 });
      const before = await page.locator('[data-part="step-details"]').innerText();
      await page.evaluate(() => {
        (window as unknown as { kept: boolean }).kept = true;
      });
      appendFileSync(sessionPath(p, "lsx"), sessionLine("live second", "2026-11-09T10:00:05.000Z"));
      await until("the new line", async () => (await lines.count()) === 2, 30000);
      assert((await lines.nth(1).innerText()).includes("live second"), "the new line is last");
      assert(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept === true), "no reload");
      assert(JSON.stringify(await selected()) === JSON.stringify(["1 - 2"]), `tab unchanged: ${JSON.stringify(await selected())}`);
      assert((await page.locator('[data-part="step-details"]').count()) === 1, "details still open");
      assert((await page.locator('[data-part="step-details"]').innerText()) === before, "details unchanged");
    });
  } finally {
    await b.close();
  }
});
