// ui-board/05 step 05.4: a subtree with only done and archived tickets shows Build on its map card, and no Resume or Restart….
import { assert, browser, check, decide, mapCard, planned, toDone, withServer } from "./resume-lib";

check("05.4", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      decide(p, "reports", "app");
      p.append(planned("reports/1", "Done one"), planned("reports/2", "Done two"), planned("reports/3", "Archived one"));
      p.append(...toDone("reports/1"), ...toDone("reports/2"), { type: "ticket_archived", id: "reports/3", reason: "dropped", actor: "me" });
      const page = await b.newPage({ viewport: { width: 1800, height: 900 } });
      await page.goto(`${url}/map/reports`);
      const build = page.locator('[data-part="build"][data-subtree="reports"]');
      await build.waitFor({ timeout: 20000 });
      const text = (await build.innerText()).replace(/\s+/g, " ");
      assert(/\bBuild\b/.test(text), `the card shows Build: ${text}`);
      assert((await build.locator("button", { hasText: /^Build$/ }).count()) === 1, "a Build button");
      assert((await mapCard(page, "reports").count()) === 0, "no run controls on the card");
      const body = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      assert(!/\bResume\b/.test(body), "the page does not show Resume");
      assert(!/Restart…/.test(body), "the page does not show Restart…");
      assert((await page.locator('[data-action="resume"], [data-action="restart"]').count()) === 0, "no resume or restart action");
    });
  } finally {
    await b.close();
  }
});
