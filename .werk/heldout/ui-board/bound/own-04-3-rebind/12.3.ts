// ui-board/12 step 12.3: drawer, full view, chip, Back and close keep the chat pane open.
import { assert, browser, check, threeTickets, withServer } from "./ticket-lib";

check("12.3", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      threeTickets(p);
      const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
      const chat = page.locator('[data-slot="chat"]');
      const path = (id: string) => `/board/${encodeURIComponent(id)}`;
      const at = async (id: string) => {
        await page.waitForFunction((want) => location.pathname === want, path(id), { timeout: 15000 });
        await page.locator(`[data-ticket-view="${id}"]`).waitFor({ timeout: 15000 });
      };
      await page.goto(`${url}/board`);
      await chat.waitFor({ timeout: 15000 });
      await page.locator('[data-ticket="app/24"]').click();
      const drawer = page.locator('[data-part="drawer"][data-ticket-open="app/24"]');
      await drawer.waitFor({ timeout: 15000 });
      await drawer.locator('[data-part="open-full"]').click();
      await at("app/24");
      assert(await chat.isVisible(), "chat pane open on the full view");
      await page.locator('[data-ticket-chip="app/12"]').click();
      await at("app/12");
      assert(await chat.isVisible(), "chat pane open on T-12");
      await page.goBack();
      await at("app/24");
      await page.locator('[data-part="ticket-close"]').click();
      await page.waitForFunction(() => location.pathname === "/board", undefined, { timeout: 15000 });
      await page.locator('[data-view="board"]').waitFor({ timeout: 15000 });
      assert(await chat.isVisible(), "chat pane open on the board");
    });
  } finally {
    await b.close();
  }
});
