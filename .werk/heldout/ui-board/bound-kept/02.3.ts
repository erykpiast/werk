// ui-board/02 step 02.3: a plan whose process is gone shows stopped.
import { assert, browser, check, project, startServer } from "./lib";

check("02.3", async () => {
  const p = project();
  const server = await startServer(p);
  const b = await browser();
  try {
    const dead = Bun.spawn(["true"]);
    await dead.exited;
    p.append(
      { type: "plan_started", plan: "plan-ui-board", subtree: "ui-board", pid: dead.pid, stamp: { commit: "c" } },
      { type: "plan_stepped", plan: "plan-ui-board", step: "spec writer" },
    );
    const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`${server.url}/board`);
    const card = page.locator('[data-plan-card="ui-board"]');
    await card.waitFor({ timeout: 15000 });
    const text = await card.innerText();
    assert(text.includes("stopped"), `says stopped: ${text}`);
    assert(/process is gone/.test(text), `reason names the lost process: ${text}`);
    assert((await card.locator('[data-part="pulse"]').count()) === 0, "no live dot on the card");
    assert(!/creating/.test(text), "does not say creating");
  } finally {
    await b.close();
    await server.stop();
    p.done();
  }
});
