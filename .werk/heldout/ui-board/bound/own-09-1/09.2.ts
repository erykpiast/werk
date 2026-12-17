// ui-board/09 step 09.2: a click on the marker shows the board in the same page, the plan drawer open and the chat pane still open.
import { drawerOf } from "./plan-drawer-lib";
import { assert, browser, check, creatingPlan, marker, withServer } from "./marker-lib";

check("09.2", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      creatingPlan(p);
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.goto(`${url}/map/app`);
      const right = page.locator('[data-pane="right"]');
      await right.waitFor({ state: "visible", timeout: 20000 });
      await marker(page).waitFor({ timeout: 20000 });
      await page.evaluate(() => {
        (window as unknown as { kept: boolean }).kept = true;
      });
      await marker(page).click();
      await page.locator('[data-view="board"]').waitFor({ state: "visible", timeout: 20000 });
      await drawerOf(page).waitFor({ state: "visible", timeout: 20000 });
      assert(await right.isVisible(), "chat pane closed");
      const kept = await page.evaluate(() => (window as unknown as { kept?: boolean }).kept);
      assert(kept === true, "the page reloaded");
      const head = await drawerOf(page).innerText();
      assert(/app/.test(head), `drawer is of the plan of app: ${head.slice(0, 80)}`);
    });
  } finally {
    await b.close();
  }
});
