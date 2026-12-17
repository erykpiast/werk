// ui-board/09 step 09.4: the board address with a plan's drawer open shows the board and the drawer; with an extra path part it shows a not-found message and no board.
import { drawerOf } from "./plan-drawer-lib";
import { assert, browser, check, creatingPlan, withServer } from "./marker-lib";

check("09.4", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      creatingPlan(p);
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.goto(`${url}/board#open-plan-app`);
      await page.locator('[data-view="board"]').waitFor({ state: "visible", timeout: 20000 });
      await drawerOf(page).waitFor({ state: "visible", timeout: 20000 });

      const res = await page.goto(`${url}/board/extra#open-plan-app`);
      await page.waitForLoadState("networkidle");
      const body = await page.locator("body").innerText();
      assert(/not found/i.test(body), `not-found message: status ${res?.status()} body ${body.slice(0, 100)}`);
      assert((await page.locator('[data-view="board"]').count()) === 0, "a board shows");
      assert((await drawerOf(page).count()) === 0, "a drawer shows");
    });
  } finally {
    await b.close();
  }
});
