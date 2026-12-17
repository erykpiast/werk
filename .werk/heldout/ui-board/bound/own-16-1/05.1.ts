// ui-board/05 step 05.1: an unfinished subtree shows Resume and Restart… on its map card and its plan card, and no Build.
import { assert, browser, check, decide, mapCard, moved, planCardOf, planned, resumeLarger, toDone, withServer, livePid } from "./resume-lib";

check("05.1", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withServer(async (p, url) => {
      decide(p, "invoices", "app");
      p.append(planned("invoices/1", "A done ticket"), planned("invoices/2", "A building ticket"), planned("invoices/3", "A ready ticket"));
      p.append(...toDone("invoices/1"), moved("invoices/2", "building"));
      p.append({ type: "build_started", build: "b-inv-2", id: "invoices/2", pid: live.pid, cap: 5, stamp: { commit: "abc" } });
      const page = await b.newPage({ viewport: { width: 1800, height: 900 } });
      await page.goto(`${url}/map/invoices`);
      const hero = mapCard(page, "invoices");
      await hero.waitFor({ timeout: 20000 });
      const text = async (c: typeof hero) => (await c.innerText()).replace(/\s+/g, " ");
      const mapText = await text(hero);
      assert(/Resume/.test(mapText) && /Restart…/.test(mapText), `map card shows Resume and Restart…: ${mapText}`);
      assert(!/\bBuild\b/.test(mapText), `map card does not show Build: ${mapText}`);
      assert((await page.locator('[data-part="build"]').count()) === 0, "no Build control on the map card");
      assert((await hero.locator('[data-action="resume"]').isVisible()) && (await hero.locator('[data-action="restart"]').isVisible()), "both visible on the map card");
      const m = await resumeLarger(hero);
      assert(m.larger, `Resume is larger than Restart… on the map card: ${JSON.stringify(m)}`);

      await page.goto(`${url}/board`);
      const card = planCardOf(page, "invoices");
      await card.waitFor({ timeout: 20000 });
      const planText = await text(card);
      assert(/Resume/.test(planText) && /Restart…/.test(planText), `plan card shows Resume and Restart…: ${planText}`);
      assert(!/\bBuild\b/.test(planText), `plan card does not show Build: ${planText}`);
      assert((await card.locator('[data-action="build"], [data-part="build"]').count()) === 0, "no Build control on the plan card");
      const pm = await resumeLarger(card);
      assert(pm.larger, `Resume is larger than Restart… on the plan card: ${JSON.stringify(pm)}`);
      assert((await card.locator('[data-action="resume"]').innerText()).trim() === "Resume", "same Resume label");
      assert((await card.locator('[data-action="restart"]').innerText()).trim() === "Restart…", "same Restart… label");
    });
  } finally {
    live.stop();
    await b.close();
  }
});
