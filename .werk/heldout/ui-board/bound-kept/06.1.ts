// ui-board/06 step 06.1: a person stops a plan while its fake agents run; a declined confirmation changes nothing; a confirmed stop ends it stopped and no run starts.
import { assert, browser, check, drawerOf, openBoard, planCardOf, slowPlan, startPlan, until, withServer } from "./stop-lib";

check("06.1", async () => {
  const b = await browser();
  let plan: ReturnType<typeof startPlan> | undefined;
  try {
    await withServer(async (p, url) => {
      slowPlan(p);
      plan = startPlan(p, false);
      await until("the plan to start", () => p.events().some((e) => e.type === "plan_started"));
      await until("the spec writer step", () => p.events().some((e) => e.type === "plan_stepped"));
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await openBoard(page, url);
      const card = planCardOf(page, "app");
      await card.locator('[data-plan-state="creating"], [data-part="plan-state"]').first().waitFor();
      await until("card shows creating", async () => (await card.getAttribute("data-plan-state")) === "creating");
      const stop = card.locator('[data-action="stop"]');
      assert((await stop.count()) === 1, "the card shows a stop control");
      await stop.click();
      const dialog = page.locator('[data-part="stop-confirm"]');
      await dialog.waitFor({ timeout: 10000 });
      await dialog.locator('[data-answer="keep"]').click();
      await dialog.waitFor({ state: "hidden", timeout: 10000 });
      assert((await card.getAttribute("data-plan-state")) === "creating", "still creating after declining");
      assert((await card.locator('[data-action="stop"]').count()) === 1, "still shows the stop control after declining");
      assert(!p.events().some((e) => e.type === "plan_ended"), "no plan end after declining");

      await card.locator('[data-action="stop"]').click();
      await dialog.waitFor({ timeout: 10000 });
      await dialog.locator('[data-answer="stop"]').click();
      await until("card shows stopped", async () => (await card.getAttribute("data-plan-state")) === "stopped", 20000);
      const text = (await card.innerText()).replace(/\s+/g, " ");
      assert(text.includes("stopped by a person"), `card shows the reason: ${text}`);
      assert((await card.locator('[data-action="stop"]').count()) === 0, "no stop control after the stop");
      await card.locator('[data-part="plan-open"]').click();
      const d = drawerOf(page);
      await d.waitFor({ timeout: 20000 });
      const end = (await d.locator('[data-part="plan-end"]').innerText()).replace(/\s+/g, " ");
      assert(/stopped/.test(end) && end.includes("stopped by a person"), `drawer end: ${end}`);
      const ev = p.events();
      assert(!ev.some((e) => e.type === "run_started"), "no run starts");
      assert(!ev.some((e) => e.type === "ticket_moved" && e.to === "building"), "no ticket moves to building");
      assert((await page.locator('[data-column="building"] [data-ticket], [data-column="building"] li').count()) === 0, "no ticket in the building column");
    });
  } finally {
    plan?.killGroup("SIGKILL");
    await b.close();
  }
});
