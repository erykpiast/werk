// ui-board/06 step 06.2: a person stops the merge loop of a plan-with-run process; the plan card and the drawer show stopped and no further ticket builds.
import {
  assert,
  browser,
  buildingCard,
  check,
  drawerOf,
  slowRun,
  startPlan,
  until,
  withServer,
} from "./stop-lib";

check("06.2", async () => {
  const b = await browser();
  let plan: ReturnType<typeof startPlan> | undefined;
  try {
    await withServer(async (p, url) => {
      slowRun(p);
      plan = startPlan(p, true);
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      const card = await buildingCard(p, page, url);
      await card.locator('[data-action="stop"]').click();
      const dialog = page.locator('[data-part="stop-confirm"]');
      await dialog.waitFor({ timeout: 10000 });
      await dialog.locator('[data-answer="stop"]').click();
      await until(
        "card shows stopped",
        async () => (await card.getAttribute("data-plan-state")) === "stopped",
        30000,
      );
      const text = (await card.innerText()).replace(/\s+/g, " ");
      assert(text.includes("stopped by a person"), `card shows the reason: ${text}`);
      assert(
        (await card.locator('[data-action="stop"]').count()) === 0,
        "no stop control after the stop",
      );
      const runEnd = p.events().find((e) => e.type === "run_ended");
      assert(
        runEnd && runEnd.how === "stopped" && runEnd.reason === "stopped by a person",
        `run end: ${JSON.stringify(runEnd)}`,
      );
      await card.locator('[data-part="plan-open"]').click();
      const d = drawerOf(page);
      await d.waitFor({ timeout: 20000 });
      await d.locator('[data-part="plan-end"]').waitFor({ timeout: 20000 });
      const drawer = (await d.innerText()).replace(/\s+/g, " ");
      assert(
        /run/i.test(drawer) && /stopped/.test(drawer) && drawer.includes("stopped by a person"),
        `drawer shows the run ended stopped by a person: ${drawer}`,
      );
      const ev = p.events();
      const after = ev.slice(ev.findIndex((e) => e.type === "run_ended") + 1);
      assert(
        !after.some((e) => e.type === "ticket_moved" && e.to === "building"),
        `no ticket builds after the stop: ${JSON.stringify(after)}`,
      );
      assert(
        plan &&
          (await Promise.race([plan.proc.exited, Bun.sleep(5000).then(() => undefined)])) !==
            undefined,
        "the process ended",
      );
    });
  } finally {
    plan?.killGroup("SIGKILL");
    await b.close();
  }
});
