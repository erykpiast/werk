// ui-board/07 step 07.3: a creating plan shows the spec writer lines, the ticket writer as not started, empty looks for the final log and the ticket list, and no error.
import { assert, browser, check, drawerOf, pipeline, planCardOf, sessionFile, sessionLine, stamp, stepStarted, withServer } from "./plan-drawer-lib";

check("07.3", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      sessionFile(p, "pc-spec", sessionLine("working on the spec"));
      pipeline(p, stepStarted("plan-pc", "pc-spec", "spec-writer"));
      p.append({ type: "plan_started", plan: "plan-pc", subtree: "app", pid: process.pid, stamp });
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.goto(`${url}/board`);
      const card = planCardOf(page, "app");
      await card.waitFor({ timeout: 20000 });
      assert((await card.getAttribute("data-plan-state")) === "creating", "the plan is creating");
      await card.locator('[data-part="plan-open"]').click();
      const d = drawerOf(page);
      await d.locator('[data-log="spec-writer"] [data-part="log-line"]').first().waitFor({ timeout: 20000 });
      assert((await d.locator('[data-log="spec-writer"]').innerText()).includes("working on the spec"), "spec writer lines");
      const tw = await d.locator('[data-log="ticket-writer"]').innerText();
      assert(/not started/i.test(tw), `ticket writer reads not started: ${tw}`);
      const fc = await d.locator('[data-log="final-check"]').innerText();
      assert(/not started/i.test(fc), `final log empty look: ${fc}`);
      const tix = await d.locator('[data-part="plan-tickets"]').innerText();
      assert(/no ticket/i.test(tix), `ticket list empty look: ${tix}`);
      const errs = await d.locator('[role="alert"], [data-part$="failed"]').count();
      assert(errs === 0, `no error in the drawer: ${errs}`);
    });
  } finally {
    await b.close();
  }
});
