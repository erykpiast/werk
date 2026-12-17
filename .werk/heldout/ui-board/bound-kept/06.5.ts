// ui-board/06 step 06.5: a stop for a process that already ended is refused with a plain message and the card does not claim a stop by a person.
import { assert, browser, buildingCard, check, slowRun, startPlan, until, withServer } from "./stop-lib";

check("06.5", async () => {
  const b = await browser();
  let plan: ReturnType<typeof startPlan> | undefined;
  try {
    await withServer(async (p, url) => {
      slowRun(p);
      plan = startPlan(p, true);
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      const card = await buildingCard(p, page, url);
      // The process ends on its own and writes no end, so the log does not grow and the page is not told.
      const before = p.events().length;
      plan.killGroup("SIGKILL");
      await plan.proc.exited;
      assert(p.events().length === before, "the log did not grow");
      assert((await card.getAttribute("data-plan-state")) === "building", "the page still shows building");
      await card.locator('[data-action="stop"]').click();
      const dialog = page.locator('[data-part="stop-confirm"]');
      await dialog.waitFor({ timeout: 10000 });
      await dialog.locator('[data-answer="stop"]').click();
      const error = dialog.locator('[data-part="error"]');
      await error.waitFor({ timeout: 10000 });
      const message = (await error.innerText()).trim();
      assert(/no (live |plan or run )?process/i.test(message), `plain message about no live process: ${message}`);
      const text = (await card.innerText()).replace(/\s+/g, " ");
      assert(!text.includes("stopped by a person"), `the card does not claim a stop by a person: ${text}`);
      assert(!p.events().some((e) => JSON.stringify(e).includes("stopped by a person")), "no event records a stop by a person");
    });
  } finally {
    plan?.killGroup("SIGKILL");
    await b.close();
  }
});
