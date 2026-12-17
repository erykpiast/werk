// ui-board/12 step 12.4: no blocker shows an empty slot "none"; the rail stays in view while the wide pane scrolls.
import { assert, browser, check, file, plan, writeTicketFile, withServer } from "./ticket-lib";

check("12.4", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      plan(p, "app/30", "Ticket thirty");
      writeTicketFile(p, "app/30", file("Ticket thirty", { criteria: ["The thing is brief and visible"] }));
      // A long list of build attempts: many passes in the log.
      for (let i = 1; i <= 60; i++) {
        p.append({ type: "pass_recorded", ticket: "app/30", build: "b1", n: i, result: "red" });
      }
      const page = await b.newPage({ viewport: { width: 1400, height: 500 } });
      await page.goto(`${url}/board/${encodeURIComponent("app/30")}`);
      const view = page.locator('[data-view="ticket"]');
      await view.waitFor({ timeout: 20000 });
      const left = await view.locator('[data-part="blocked-by"]').innerText();
      assert(left.trim() === "none", `left slot says none: ${left}`);
      assert((await view.locator('[data-part="blocked-by"] [data-part="empty-slot"]').count()) === 1, "an empty slot");
      // Scroll to the end of the wide pane.
      await view.locator('[data-part="wide-pane"]').evaluate((el) => {
        const filler = document.createElement("div");
        filler.style.height = "0";
        void filler;
        el.scrollIntoView({ block: "end" });
      });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.mouse.wheel(0, 100000);
      await page.waitForTimeout(300);
      const brief = view.locator('[data-part="rail"] [data-part="brief"]');
      assert(await brief.isVisible(), "brief visible in the rail");
      const box = await brief.boundingBox();
      const vp = page.viewportSize();
      assert(box && vp && box.y >= 0 && box.y + box.height <= vp.height, `brief within the viewport: ${JSON.stringify(box)}`);
      assert((await view.locator('[data-part="rail"]').innerText()).includes("The thing is brief and visible"), "criteria in the rail");
      assert((await view.locator('[data-part="wide-pane"]').count()) === 1, "the wide pane exists");
      const wide = await view.locator('[data-part="wide-pane"]').innerText();
      assert(/status/i.test(wide) && /pass/i.test(wide), `status line and passes in the wide pane: ${wide}`);
    });
  } finally {
    await b.close();
  }
});
