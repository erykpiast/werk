// ui-board/06 step 06.5: a stop for a process that ended on its own is refused with a plain message and the card does not claim a stop by a person.
import { assert, browser, check, livePid, plan, planStart, planEnd, runStart, move, withBoard } from "./card-lib";
import { cardOf, pressStop, stopOf, text } from "./stop-lib";

check("06.5", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withBoard(async (p, url) => {
      p.append(planStart("pl1", "app", live.pid), plan("app/1", "A ticket", { plan: "pl1" }), planEnd("pl1"), runStart("r1", "app", live.pid, "pl1"), move("app/1", "building"));
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${url}/board`);
      await cardOf(page, "app").waitFor({ timeout: 20000 });
      await stopOf(page, "app").waitFor({ timeout: 10000 });
      assert((await cardOf(page, "app").getAttribute("data-plan-state")) === "building", "card shows building");
      live.stop();
      await Bun.sleep(1000);
      await pressStop(page, "app", "stop");
      const alert = page.locator('[data-part="stop-confirm"] [role="alert"], [data-part="stop-confirm"] [data-part="error"]');
      await alert.first().waitFor({ timeout: 10000 });
      const msg = (await alert.first().innerText()).trim();
      assert(/no .*process/i.test(msg), `plain message about no live process: ${msg}`);
      const t = await text(page, "app");
      assert(!t.includes("stopped by a person"), `card does not claim a stop by a person: ${t}`);
      assert(!p.events().some((e) => JSON.stringify(e).includes("stopped by a person")), "no log event claims a stop by a person");
    });
  } finally {
    live.stop();
    await b.close();
  }
});
