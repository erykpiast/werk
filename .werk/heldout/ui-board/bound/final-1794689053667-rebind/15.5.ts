// ui-board/15 step 15.5: old steps with no pass number land in the pass of the check's step id or of the time window.
// A box is a step recorded in the pass; a dashed box only repeats a step name that an earlier pass ran, so only solid boxes count.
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
      // No step carries a pass number. The builder and the check name their pass in the step id; the third step names none.
      pipeline(
        p,
        { type: "step_started", run: "ob1", stepId: "ob1-p1-builder", step: "builder", at: hoursAgo(7) },
        { type: "step_started", run: "ob1", stepId: "old-s1", step: "legacy-window-step", at: hoursAgo(6.5) },
        { type: "step_started", run: "ob1", stepId: "ob1-p2-test", step: "check test", at: hoursAgo(4) },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      await tabs(page);
      const solid = async (label: string) => {
        await page.locator(`[data-part="pass-tab"][data-pass="${label}"]`).click();
        await page.locator('[data-part="boxes"]').waitFor({ timeout: 10000 });
        return page.locator('[data-part="box"][data-dashed="false"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-step")));
      };
      const two = await solid("1 - 2");
      assert(two.includes("check test"), `the check shows under 1 - 2: ${two}`);
      assert(!two.includes("legacy-window-step"), `the other step is not under 1 - 2: ${two}`);
      const one = await solid("1 - 1");
      assert(one.includes("legacy-window-step"), `the other step shows under 1 - 1: ${one}`);
      assert(!one.includes("check test"), `the check is not solid under 1 - 1: ${one}`);
    });
  } finally {
    await b.close();
  }
});
