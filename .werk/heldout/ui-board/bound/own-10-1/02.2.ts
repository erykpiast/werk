// ui-board/02 step 02.2: a plan that stops on an open card leaves the reason on the board.
import { assert, browser, check, planScript, project, startServer } from "./lib";

check("02.2", async () => {
  const p = project();
  const server = await startServer(p);
  const b = await browser();
  try {
    const add = p.run("add", "ui-open", "--title", "Still open", "--why", "w", "--parent", "ui-board", "--status", "open", "--who", "you");
    assert(add.code === 0, `add: ${add.err}`);
    assert(p.run("accept", "ui-open", "--actor", "you").code === 0, "accept the open card");
    p.play(planScript("ui-board"));
    const plan = p.run("plan", "ui-board");
    assert(plan.code === 2, `plan stops with exit 2, got ${plan.code}: ${plan.err}`);
    assert(!p.events().some((e) => e.type === "ticket_planned"), "no tickets were placed");

    const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`${server.url}/board`);
    const card = page.locator('[data-plan-card="ui-board"]');
    await card.waitFor({ timeout: 15000 });
    assert((await page.locator("[data-plan-card]").count()) === 1, "one plan card");
    const text = await card.innerText();
    assert(text.includes("stopped"), `says stopped: ${text}`);
    assert(text.includes("ui-open"), `reason names the open card: ${text}`);
    assert((await card.getAttribute("data-plan-state")) === "stopped", "state is stopped");
  } finally {
    await b.close();
    await server.stop();
    p.done();
  }
});
