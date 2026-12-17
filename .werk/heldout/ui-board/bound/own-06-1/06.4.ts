// ui-board/06 step 06.4: a plan process killed from outside before it writes an end shows stopped after a reload, with no stop control.
import { assert, browser, check, livePid, plan, planStart, withBoard } from "./card-lib";
import { cardOf, stopOf, text, waitState } from "./stop-lib";

check("06.4", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withBoard(async (p, url) => {
      p.append(planStart("pl1", "app", live.pid), plan("app/1", "A ticket", { plan: "pl1" }));
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${url}/board`);
      await cardOf(page, "app").waitFor({ timeout: 20000 });
      await stopOf(page, "app").waitFor({ timeout: 10000 });
      live.stop();
      await Bun.sleep(1000);
      await page.reload();
      await cardOf(page, "app").waitFor({ timeout: 20000 });
      await waitState(page, "app", "stopped", 10000);
      const t = await text(page, "app");
      assert(t.includes("stopped"), `card says stopped: ${t}`);
      assert((await stopOf(page, "app").count()) === 0, "no stop control");
    });
  } finally {
    live.stop();
    await b.close();
  }
});
