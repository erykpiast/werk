// ui-board/12 step 12.2: an address with no ticket says the ticket is not found; an extra path part says the page is not found.
import { assert, browser, check, threeTickets, withServer } from "./ticket-lib";

check("12.2", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      threeTickets(p);
      const page = await b.newPage();
      await page.goto(`${url}/board/${encodeURIComponent("app/999")}`);
      await page.getByText(/ticket not found/i).first().waitFor({ timeout: 20000 });
      assert((await page.locator('[data-view="ticket"]').count()) === 0, "no ticket view for T-999");
      const res = await page.goto(`${url}/board/${encodeURIComponent("app/24")}/extra`);
      const body = await page.locator("body").innerText();
      assert(/page.*not found|not found/i.test(body), `page says not found: status ${res?.status()} body ${body}`);
      assert(res?.status() === 404 && !/ticket/i.test(body), `a page-level not found, not a ticket one: ${res?.status()} ${body}`);
      assert((await page.locator('[data-view="ticket"]').count()) === 0, "no ticket view shows");
    });
  } finally {
    await b.close();
  }
});
