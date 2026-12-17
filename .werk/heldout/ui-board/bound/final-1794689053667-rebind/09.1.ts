// ui-board/09 step 09.1: the root card of a subtree shows a planning marker with the plan's step; another subtree's root card shows none.
import { assert, browser, check, creatingPlan, marker, withServer } from "./marker-lib";

check("09.1", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      creatingPlan(p, "spec writer"); // the product names the spec step "spec writer"; "writing the spec" is not a legal plan step
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.goto(`${url}/map/app`);
      await marker(page).waitFor({ timeout: 20000 });
      const text = await marker(page).innerText();
      assert(text.includes("spec writer"), `marker text: ${text}`);
      await page.goto(`${url}/map/ui-map`);
      await page.locator('[data-part="hero"]').waitFor({ timeout: 20000 });
      await page.waitForLoadState("networkidle");
      assert((await marker(page).count()) === 0, "a marker shows on another subtree's root card");
    });
  } finally {
    await b.close();
  }
});
