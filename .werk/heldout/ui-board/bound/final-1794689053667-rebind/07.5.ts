// ui-board/07 step 07.5: the plan read address with an extra path part shows a not-found message and no drawer content.
import { assert, browser, check, finishedPlan, withServer } from "./plan-drawer-lib";

check("07.5", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      finishedPlan(p);
      const page = await b.newPage();
      const ok = await page.goto(`${url}/api/plan/app`);
      assert(ok?.status() === 200, "the plain address answers");
      const res = await page.goto(`${url}/api/plan/app/extra`);
      assert(res?.status() === 404, `status ${res?.status()}`);
      const text = await page.locator("body").innerText();
      assert(/no plan|not found/i.test(text), `a not-found message: ${text}`);
      for (const s of ["spec writer line one", "The spec text of the plan.", "First plan ticket", "every check passed"]) {
        assert(!text.includes(s), `no drawer content "${s}"`);
      }
    });
  } finally {
    await b.close();
  }
});
