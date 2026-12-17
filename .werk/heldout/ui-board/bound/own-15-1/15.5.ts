// ui-board/15 step 15.5: old steps with no pass number land in the pass of the check id or of the time window.
import { assert, browser, buildEnd, buildStart, check, hoursAgo, pipeline, planAt, record, tabs, ticketUrl, withServer } from "./pass-tabs-lib";

check("15.5", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "Old pipeline", [], hoursAgo(9));
      p.append(
        { type: "ticket_moved", id: "app/1", to: "building", at: hoursAgo(8) },
        buildStart("ob1", "app/1", hoursAgo(8)),
        record("ob1", 1, "red", hoursAgo(5)),
        record("ob1", 2, "green", hoursAgo(3)),
        buildEnd("ob1", hoursAgo(2.5)),
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "done", at: hoursAgo(2) },
      );
      pipeline(
        p,
        { type: "step_started", run: "ob1", stepId: "ob1-p1-builder", step: "builder", pass: 1, at: hoursAgo(7) },
        { type: "step_started", run: "ob1", stepId: "old-s1", step: "legacy-window-step", at: hoursAgo(6.5) },
        { type: "step_started", run: "ob1", stepId: "ob1-p2-test", step: "check test", at: hoursAgo(4) },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      await tabs(page);
      const pane = page.locator('[data-part="wide-pane"]');
      const see = async (label: string) => {
        await page.locator(`[data-part="pass-tab"][data-pass="${label}"]`).click();
        return (await pane.innerText()).replace(/\s+/g, " ");
      };
      const two = await see("1 - 2");
      assert(/check test/.test(two), `the check shows under 1 - 2: ${two}`);
      assert(!/legacy-window-step/.test(two), `the other step is not under 1 - 2: ${two}`);
      const one = await see("1 - 1");
      assert(/legacy-window-step/.test(one), `the other step shows under 1 - 1: ${one}`);
      assert(!/check test/.test(one), `the check is not under 1 - 1: ${one}`);
    });
  } finally {
    await b.close();
  }
});
