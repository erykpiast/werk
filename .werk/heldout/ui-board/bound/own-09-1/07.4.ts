// ui-board/07 step 07.4: the plan read address answers in a browser with no token, with the logs, spec, tickets and end, and nothing beyond the board and ticket reads.
import { assert, browser, check, finishedPlan, withServer } from "./plan-drawer-lib";

check("07.4", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      finishedPlan(p);
      const page = await b.newPage();
      const res = await page.goto(`${url}/api/plan/app`);
      assert(res?.status() === 200, `status ${res?.status()}`);
      const text = await page.locator("body").innerText();
      for (const s of ["spec writer line one", "ticket writer line one", "The spec text of the plan.", "First plan ticket", "Second plan ticket", "Third plan ticket", "every check passed"]) {
        assert(text.includes(s), `the content has "${s}": ${text.slice(0, 300)}`);
      }
      const d = JSON.parse(text) as Record<string, unknown>;
      assert(Array.isArray(d.tickets) && d.tickets.length === 3, "three tickets");
      assert(!/token|secret/i.test(Object.keys(d).join(",")), "no token field");
      const board = await (await fetch(`${url}/api/board`)).json();
      const boardText = JSON.stringify(board);
      assert(boardText.includes("app/1"), "the board read already allows the tickets");
    });
  } finally {
    await b.close();
  }
});
