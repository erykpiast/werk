// ui-board/13 step 13.1: a failed ticket shows a red status line with the pass label, the gate and the card.
import { assert, browser, check, failedTicket, lineOf, noPassName, ticketUrl, withServer } from "./line-lib";

check("13.1", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      failedTicket(p);
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const l = await lineOf(page);
      assert(l.role === "failed", `red colour role: ${l.role}`);
      assert(/^Failed at 1 - 2: grader gap on #?ui-filter-order/.test(l.first), `first line: ${l.first}`);
      assert(/lint/.test(l.second), `second line names 1 - 1 stopped at lint: ${l.second}`);
      assert(/1 - 1 stopped at lint with 3 issues/.test(l.second), `second line says "1 - 1 stopped at lint with 3 issues": ${l.second}`);
      assert(/\b3 h\b/.test(l.second) && !/\b4 h\b/.test(l.second), `second line gives the time since the move into the column (3 h): ${l.second}`);
      assert(/3 h/.test(l.chip), `state chip shows the same time: ${l.chip}`);
      assert(l.chipState === "ready", `ticket stays in its column: ${l.chipState}`);
      assert(noPassName(`${l.first} ${l.second}`), `no pass-name word: ${l.first} / ${l.second}`);
    });
  } finally {
    await b.close();
  }
});
