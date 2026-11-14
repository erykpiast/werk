// ui-board/13 step 13.4: a ticket's full view address loads and reloads with its status line; a near miss shows not-found.
import { assert, browser, check, failedTicket, lineOf, ticketUrl, withServer } from "./line-lib";

check("13.4", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      failedTicket(p);
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const one = await lineOf(page);
      assert(one.role === "failed", `red status line on load: ${one.role}`);
      assert(/^Failed at 1 - 2/.test(one.first), `first line: ${one.first}`);
      assert((await page.locator('[data-part="wide-pane"] [data-part="status-line"]').count()) === 1, "status line sits in the wide pane");
      assert(/3 h/.test(one.second) && /3 h/.test(one.chip), `time in state on load: ${one.second} | ${one.chip}`);
      await page.reload();
      const two = await lineOf(page);
      assert(two.first === one.first && two.role === one.role, `same line after reload: ${two.first}`);
      assert(/3 h/.test(two.second) && /3 h/.test(two.chip), `same time after reload: ${two.second} | ${two.chip}`);
      await page.goto(`${ticketUrl(url, "app/1")}/extra`);
      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(1500);
      assert((await page.locator('[data-part="status-line"]').count()) === 0, "no status line on the near miss");
      const body = await page.locator("body").innerText();
      assert(/not found/i.test(body), `a not-found message: ${body.slice(0, 200)}`);
    });
  } finally {
    await b.close();
  }
});
