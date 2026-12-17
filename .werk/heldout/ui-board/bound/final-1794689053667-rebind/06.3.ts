// ui-board/06 step 06.3: a plan whose final held-out run has ended shows done and no stop control.
import { assert, browser, check, openBoard, withServer } from "./stop-lib";

const stamp = { commit: "abc" };

check("06.3", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      p.append(
        { type: "plan_started", plan: "plan-d", subtree: "app", pid: process.pid, stamp },
        { type: "ticket_planned", id: "app/1", title: "A done ticket", blocked_by: [], cards: {}, plan: "plan-d" },
        { type: "plan_ended", plan: "plan-d", how: "ok", reason: "placed" },
        { type: "run_started", run: "run-d", subtree: "app", pid: process.pid, stamp, plan: "plan-d" },
        { type: "ticket_moved", id: "app/1", to: "building" },
        { type: "ticket_moved", id: "app/1", to: "merging" },
        { type: "ticket_merged", id: "app/1", commit: "c1", base: "b1", red: [] },
        { type: "ticket_moved", id: "app/1", to: "done" },
        { type: "run_ended", run: "run-d", how: "finished", reason: "every ticket is merged" },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await openBoard(page, url);
      const card = page.locator('[data-plan-card="app"]');
      assert((await card.getAttribute("data-plan-state")) === "done", `state: ${await card.getAttribute("data-plan-state")}`);
      assert(/done/.test(await card.locator('[data-part="plan-state"]').innerText()), "the card shows done");
      assert((await card.locator('[data-action="stop"]').count()) === 0, "no stop control");
    });
  } finally {
    await b.close();
  }
});
