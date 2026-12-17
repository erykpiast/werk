// ui-board/12 step 12.1: the address of a ticket's full view shows the header, the rail and the graph, and survives a reload.
import { assert, browser, check, T24, threeTickets, withServer } from "./ticket-lib";

check("12.1", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      threeTickets(p);
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      const view = page.locator('[data-view="ticket"]');
      const verify = async () => {
        await view.waitFor({ timeout: 20000 });
        const header = view.locator("header");
        const head = await header.innerText();
        assert(head.includes("app/24"), `header has the id: ${head}`);
        assert(head.includes(T24), `header has the full title: ${head}`);
        assert((await view.locator('[data-part="state-chip"]').count()) === 1, "a state chip");
        assert((await view.locator('[data-part="archive"]').count()) === 1, "an archive control");
        assert((await view.locator('[data-part="ticket-close"]').count()) === 1, "a close control");
        const rail = await view.locator('[data-part="rail"]').innerText();
        assert(rail.includes("The list shows a count") && rail.includes("The count updates"), `rail brief criteria: ${rail}`);
        assert((await view.locator('[data-part="rail"] [data-part="cites"]').innerText()).includes("#ui-board"), "rail cited cards");
        assert(rail.includes("search module") && rail.includes("list view"), "rail touched modules");
        assert(rail.includes("make test") && rail.includes("make lint"), "rail checks");
        const left = await view.locator('[data-part="blocked-by"]').innerText();
        assert(left.includes("app/12") && left.includes("building"), `left has app/12 building: ${left}`);
        assert(left.includes("app/14") && /queued|ready/.test(left), `left has app/14 queued (ready column): ${left}`);
        assert((await view.locator('[data-part="graph-self"]').innerText()).includes("app/24"), "middle is app/24");
        const right = view.locator('[data-part="blocks"]');
        assert((await right.locator('[data-part="empty-slot"]').innerText()).trim() === "none", "empty slot none on the right");
      };
      await page.goto(`${url}/board/${encodeURIComponent("app/24")}`);
      await verify();
      await page.reload();
      await verify();
    });
  } finally {
    await b.close();
  }
});
