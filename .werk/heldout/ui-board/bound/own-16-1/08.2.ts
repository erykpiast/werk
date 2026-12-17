// ui-board/08 step 08.2: the live dot shows only on a ticket that a live session builds, right before the id; it goes when the session ends.
import { assert, browser, check, until, livePid, move, plan, sessionStart, withBoard } from "./card-lib";

check("08.2", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withBoard(async (p, url) => {
      p.append(plan("app/1", "Built now"), plan("app/2", "Not built"));
      p.append(move("app/1", "building"), move("app/2", "building"));
      p.append(sessionStart("s1", "app/1", live.pid));
      const page = await b.newPage({ viewport: { width: 1200, height: 800 } });
      await page.goto(`${url}/board`);
      const one = page.locator('[data-ticket="app/1"]');
      const two = page.locator('[data-ticket="app/2"]');
      await one.waitFor({ timeout: 20000 });
      await two.waitFor({ timeout: 20000 });
      await one.locator('[data-part="pulse"]').waitFor({ timeout: 20000 });
      assert((await two.locator('[data-part="pulse"]').count()) === 0, "no dot on the second ticket");
      const dot = (await one.locator('[data-part="pulse"]').boundingBox()) as { x: number; y: number; width: number; height: number };
      const id = (await one.locator('[data-part="ticket-id"]').boundingBox()) as { x: number; y: number; width: number; height: number };
      const title = (await one.locator('[data-part="ticket-title"]').boundingBox()) as { y: number };
      assert(dot.x + dot.width <= id.x + 1, `dot is before the id: ${JSON.stringify({ dot, id })}`);
      assert(dot.x + dot.width >= id.x - 12, `dot is right before the id: ${JSON.stringify({ dot, id })}`);
      assert(dot.y + dot.height <= title.y && Math.abs(dot.y - id.y) < 12, "dot is on the first row");
      p.append({ type: "session_ended", session: "s1" });
      await until("the dot to go", async () => (await one.locator('[data-part="pulse"]').count()) === 0, 20000);
    });
  } finally {
    live.stop();
    await b.close();
  }
});
