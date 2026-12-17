// ui-board/06 step 06.3: a plan whose final held-out run has ended shows done and no stop control.
import { assert, browser, check, move, plan, planEnd, planStart, runStart, withBoard } from "./card-lib";
import { cardOf, stopOf, text, waitState } from "./stop-lib";

check("06.3", async () => {
  const b = await browser();
  try {
    await withBoard(async (p, url) => {
      p.append(planStart("pl1", "app", 2147483000), plan("app/1", "A ticket", { plan: "pl1" }), planEnd("pl1"));
      p.append(runStart("r1", "app", 2147483000, "pl1"));
      p.append(move("app/1", "building"), move("app/1", "merging"), { type: "ticket_merged", id: "app/1", commit: "c1", base: "b1", red: [] }, move("app/1", "done"));
      p.append({ type: "run_ended", run: "r1", how: "finished", reason: "nothing more could build or merge" });
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${url}/board`);
      await cardOf(page, "app").waitFor({ timeout: 20000 });
      await waitState(page, "app", "done", 10000);
      const t = await text(page, "app");
      assert(t.includes("done"), `card says done: ${t}`);
      assert((await stopOf(page, "app").count()) === 0, "no stop control");
      assert(!/Stop…/.test(t), `no stop text: ${t}`);
    });
  } finally {
    await b.close();
  }
});
