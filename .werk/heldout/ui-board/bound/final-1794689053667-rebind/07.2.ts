// ui-board/07 step 07.2: in the final check the open drawer shows the live final held-out log, and a line appended to it appears with no reload while the earlier lines stay.
import { appendFileSync } from "node:fs";
import { assert, browser, check, drawerOf, pipeline, planCardOf, planFiles, sessionFile, sessionLine, sessionPath, stamp, stepStarted, until, withServer } from "./plan-drawer-lib";

check("07.2", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      const run = `run-pf-${(Date.now() - 60_000).toString(36)}`;
      sessionFile(p, "pf-binder", sessionLine("binder first"));
      pipeline(p, stepStarted("main-held", "pf-binder", "binder"));
      planFiles(p, "app", "The spec.", [[1, "A merged ticket"]]);
      p.append(
        { type: "plan_started", plan: "plan-pf", subtree: "app", pid: process.pid, stamp },
        { type: "ticket_planned", id: "app/1", title: "A merged ticket", plan: "plan-pf", blocked_by: [], cards: {} },
        { type: "ticket_moved", id: "app/1", to: "building", reason: "t" },
        { type: "ticket_moved", id: "app/1", to: "merging", reason: "t" },
        { type: "ticket_moved", id: "app/1", to: "done", reason: "t" },
        { type: "plan_ended", plan: "plan-pf", how: "ok", reason: "every check passed" },
        { type: "run_started", run, subtree: "app", pid: process.pid, stamp },
      );
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.goto(`${url}/board`);
      const card = planCardOf(page, "app");
      await card.waitFor({ timeout: 20000 });
      assert((await card.getAttribute("data-plan-state")) === "final check", `state: ${await card.getAttribute("data-plan-state")}`);
      await card.locator('[data-part="plan-open"]').click();
      const lines = drawerOf(page).locator('[data-log="final-check"] [data-part="log-line"]');
      await lines.first().waitFor({ timeout: 20000 });
      assert((await lines.count()) === 1 && (await lines.first().innerText()).includes("binder first"), "the live log shows its first line");
      await page.evaluate(() => {
        (window as unknown as { kept: boolean }).kept = true;
      });
      appendFileSync(sessionPath(p, "pf-binder"), sessionLine("binder second", "2026-11-09T10:00:05.000Z"));
      await until("the new line", async () => (await lines.count()) === 2, 30000);
      assert((await lines.first().innerText()).includes("binder first"), "the first line stays in place");
      assert((await lines.nth(1).innerText()).includes("binder second"), "the new line is last");
      assert(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept === true), "no reload");
    });
  } finally {
    await b.close();
  }
});
