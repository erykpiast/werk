// ui-board/09 step 09.3: when the plan ends, the marker leaves the root card with no reload, and the board's plan card is no longer creating.
import { planCardOf } from "./plan-drawer-lib";
import { assert, browser, check, creatingPlan, endPlan, marker, until, withServer } from "./marker-lib";

check("09.3", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      creatingPlan(p);
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.goto(`${url}/map/app`);
      await marker(page).waitFor({ timeout: 20000 });
      await page.evaluate(() => {
        (window as unknown as { kept: boolean }).kept = true;
      });
      endPlan(p);
      await marker(page).waitFor({ state: "detached", timeout: 20000 });
      const kept = await page.evaluate(() => (window as unknown as { kept?: boolean }).kept);
      assert(kept === true, "the page reloaded");
      // the board shows no creating state for the plan
      await page.locator('a[href="/board"]').first().click().catch(() => page.goto(`${url}/board`));
      await page.goto(`${url}/board`);
      const card = planCardOf(page, "app");
      await card.waitFor({ timeout: 20000 });
      const state = await until("plan card state", async () => {
        const s = await card.getAttribute("data-plan-state");
        return s === "creating" ? undefined : s;
      }, 5000);
      assert(state !== "creating", `plan card state ${state}`);
    });
  } finally {
    await b.close();
  }
});
