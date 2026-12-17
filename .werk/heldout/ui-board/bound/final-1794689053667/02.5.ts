// ui-board/02 step 02.5: the board address shows the plan card row; a wrong address shows not found.
import { assert, browser, check, planScript, project, startServer } from "./lib";

check("02.5", async () => {
  const p = project();
  const server = await startServer(p);
  const b = await browser();
  try {
    p.play(planScript("ui-board"));
    assert(p.run("plan", "ui-board").code === 0, "plan ui-board");
    p.play(planScript("ui-map"));
    // A fresh launch record, so the writers play their first reply again.
    const { rmSync } = require("node:fs");
    rmSync(`${p.scriptPath}.launches.jsonl`, { force: true });
    const second = p.run("plan", "ui-map");
    assert(second.code === 0, `plan ui-map: ${second.err}`);

    const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
    const rowCheck = async (when: string) => {
      const names = await page
        .locator("[data-plan-card]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-plan-card")));
      assert(JSON.stringify(names) === JSON.stringify(["ui-board", "ui-map"]), `${when}: card order ${names}`);
      const boxes = await page
        .locator("[data-plan-card]")
        .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
      assert(Math.abs(boxes[0].y - boxes[1].y) < 2, `${when}: the cards share one row`);
      assert(boxes[0].x < boxes[1].x, `${when}: ui-board is before ui-map`);
      const colTop = (await page.locator("[data-column]").first().boundingBox())!.y;
      assert(boxes[0].y + boxes[0].height <= colTop + 1, `${when}: row is above the columns`);
      const cols = await page
        .locator("[data-column]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-column")));
      assert(
        JSON.stringify(cols) === JSON.stringify(["blocked", "ready", "building", "merging", "done"]),
        `${when}: five columns ${cols}`,
      );
    };
    await page.goto(`${server.url}/board`);
    await page.locator('[data-plan-card="ui-map"]').waitFor({ timeout: 15000 });
    await rowCheck("first load");
    await page.reload();
    await page.locator('[data-plan-card="ui-map"]').waitFor({ timeout: 15000 });
    await rowCheck("after reload");

    await page.goto(`${server.url}/board/extra`);
    await page.waitForLoadState("load");
    const body = await page.locator("body").innerText();
    assert(/not found/i.test(body), `a not-found message shows: ${body.slice(0, 200)}`);
    assert((await page.locator("[data-plan-card]").count()) === 0, "no plan cards on the wrong address");
  } finally {
    await b.close();
    await server.stop();
    p.done();
  }
});
