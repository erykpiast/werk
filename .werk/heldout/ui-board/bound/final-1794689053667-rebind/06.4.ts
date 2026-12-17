// ui-board/06 step 06.4: a plan process killed from outside before it writes an end shows stopped after a reload, with no stop control.
import { assert, browser, buildingCard, check, slowRun, startPlan, until, withServer } from "./stop-lib";

check("06.4", async () => {
  const b = await browser();
  let plan: ReturnType<typeof startPlan> | undefined;
  try {
    await withServer(async (p, url) => {
      slowRun(p);
      plan = startPlan(p, true);
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      const card = await buildingCard(p, page, url);
      assert((await card.locator('[data-action="stop"]').count()) === 1, "building with a stop control");
      plan.killGroup("SIGKILL");
      await plan.proc.exited;
      assert(!p.events().some((e) => e.type === "run_ended" || (e.type === "plan_ended" && e.how !== "ok")), "the process wrote no end");
      await page.reload();
      const again = page.locator('[data-plan-card="app"]');
      await again.waitFor({ timeout: 20000 });
      assert((await again.getAttribute("data-plan-state")) === "stopped", `state: ${await again.getAttribute("data-plan-state")}`);
      assert(/stopped/.test(await again.locator('[data-part="plan-state"]').innerText()), "the card shows stopped");
      assert((await again.locator('[data-action="stop"]').count()) === 0, "no stop control");
    });
  } finally {
    plan?.killGroup("SIGKILL");
    await b.close();
  }
});
