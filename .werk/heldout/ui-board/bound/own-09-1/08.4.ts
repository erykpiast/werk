// ui-board/08 step 08.4: the blocked reason and the archived note live in the hover text, not in the card body.
import { assert, browser, check, move, plan, withBoard } from "./card-lib";

check("08.4", async () => {
  const b = await browser();
  try {
    await withBoard(async (p, url) => {
      const REASON = "waits for the search index to be rebuilt";
      const NOTE = "dropped because the toolbar was cut";
      p.append(plan("app/1", "Blocked ticket"), plan("app/2", "Archived ticket"));
      p.append(move("app/1", "blocked", REASON));
      p.append({ type: "ticket_archived", id: "app/2", actor: "you", reason: NOTE });
      const page = await b.newPage({ viewport: { width: 1200, height: 800 } });
      await page.goto(`${url}/board`);
      const blocked = page.locator('[data-ticket="app/1"]');
      const archived = page.locator('[data-ticket="app/2"]');
      await blocked.waitFor({ timeout: 20000 });
      await archived.waitFor({ timeout: 20000 });
      assert(!(await blocked.innerText()).includes(REASON), "no reason text in the blocked card body");
      assert((await blocked.getAttribute("title"))?.includes(REASON), `hover shows the blocked reason: ${await blocked.getAttribute("title")}`);
      assert((await archived.locator('[data-part="ticket-archived"]').count()) === 1, "archived icon on the first row");
      assert(!(await archived.innerText()).includes(NOTE), "no archived note in the card body");
      const hover = await archived.getAttribute("title");
      assert(hover?.includes(NOTE), `hover shows the archived note: ${hover}`);
    });
  } finally {
    await b.close();
  }
});
