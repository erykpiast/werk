// ui-board/12 step 12.5: a cited card in the rail opens the map with that card open.
import { assert, browser, check, file, plan, writeTicketFile, withServer } from "./ticket-lib";

check("12.5", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      const w = (...a: string[]) => {
        const r = p.run(...a);
        assert(r.code === 0, `werk ${a.join(" ")}: ${r.err}${r.out}`);
      };
      w("add", "ui-board-ticket-view", "--title", "A ticket has a full view", "--why", "w", "--parent", "ui-board", "--who", "me");
      w("accept", "ui-board-ticket-view", "--actor", "you");
      w("kill", "ui-board-ticket-view", "--form", "revisit");
      w("status", "ui-board-ticket-view", "decided");
      plan(p, "app/24", "The search list shows the number of matches");
      writeTicketFile(p, "app/24", file("The search list shows the number of matches", { cites: "ui-board-ticket-view" }));
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(`${url}/board/${encodeURIComponent("app/24")}`);
      const link = page.locator('[data-part="rail"] [data-card-link="ui-board-ticket-view"]');
      await link.waitFor({ timeout: 20000 });
      assert((await link.innerText()).includes("#ui-board-ticket-view"), "link text");
      await link.click();
      await page.waitForFunction(() => location.pathname === "/map/ui-board-ticket-view", undefined, { timeout: 15000 });
      await page.getByText("A ticket has a full view").first().waitFor({ timeout: 15000 });
      assert((await page.locator('[data-view="ticket"]').count()) === 0, "the ticket view is gone");
    });
  } finally {
    await b.close();
  }
});
