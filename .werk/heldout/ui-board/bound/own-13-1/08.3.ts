// ui-board/08 step 08.3: icons on the first row, the plan link selects the plan card, the trigger button shows only on a ready ticket in an active run and builds it.
import {
  assert, browser, buildStart, check, doneWithHeldOut, livePid, move, plan, planEnd, planStart, redPass, runStart, until, withBoard,
} from "./card-lib";

check("08.3", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withBoard(async (p, url) => {
      p.append(planStart("p1", "app", live.pid), planEnd("p1"));
      // app/9 is an unfinished blocker; app/1 has two counted failed passes and one blocker.
      p.append(plan("app/9", "The blocker", { plan: "p1" }));
      p.append(plan("app/1", "Retried and blocked", { plan: "p1", blockedBy: ["app/9"] }));
      p.append(buildStart("b1", "app/1", live.pid), redPass("b1", 1), redPass("b1", 2));
      // A done ticket carries the held-out marks; a done ticket cannot also have an open blocker in a valid log.
      p.append(plan("app/2", "Done with marks", { plan: "p1" }));
      doneWithHeldOut(p, "app/2", live.pid, ["red", "not-run"]);
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${url}/board`);
      const one = page.locator('[data-ticket="app/1"]');
      await one.waitFor({ timeout: 20000 });
      const first = (card: typeof one, part: string) => card.locator(`[data-part="${part}"]`);
      assert((await first(one, "ticket-retries").innerText()).includes("2"), "retry count 2");
      assert((await first(one, "ticket-blockers").innerText()).includes("1"), "blocked count 1");
      const two = page.locator('[data-ticket="app/2"]');
      await two.waitFor({ timeout: 20000 });
      assert((await two.locator('[data-part^="held-out"]').count()) === 2, "held-out marks on the done ticket");
      for (const part of ["ticket-id", "ticket-retries", "ticket-blockers", "ticket-plan"]) {
        const box = await first(one, part).boundingBox();
        const title = (await first(one, "ticket-title").boundingBox()) as { y: number };
        assert(box && box.y + box.height <= title.y + 1, `${part} is on the first row`);
      }
      const id = (await first(one, "ticket-id").boundingBox()) as { x: number; width: number };
      const rt = (await first(one, "ticket-retries").boundingBox()) as { x: number };
      assert(rt.x >= id.x, "icons are on the right of the id");
      await first(one, "ticket-plan").click();
      await page.locator('[data-plan-card="app"][data-selected="true"]').waitFor({ timeout: 10000 });

      // An active run: app/3 is ready inside it; app/4 is ready in another subtree with no run.
      p.append(runStart("r1", "app", live.pid, "p1"));
      p.append(plan("app/3", "Ready in a run", { plan: "p1" }), plan("other/1", "Ready outside a run"));
      const three = page.locator('[data-ticket="app/3"]');
      await three.waitFor({ timeout: 20000 });
      await page.locator('[data-ticket="other/1"]').waitFor({ timeout: 20000 });
      const trigger = first(three, "ticket-trigger");
      await until("the trigger button on the ready ticket in the run", async () => (await trigger.count()) === 1, 15000);
      assert((await first(page.locator('[data-ticket="other/1"]'), "ticket-trigger").count()) === 0, "no trigger outside a run");
      assert((await first(two, "ticket-trigger").count()) === 0, "no trigger on a done ticket");
      await trigger.click();
      await page.locator('[data-column="building"] [data-ticket="app/3"]').waitFor({ timeout: 20000 });
    });
  } finally {
    live.stop();
    await b.close();
  }
});
