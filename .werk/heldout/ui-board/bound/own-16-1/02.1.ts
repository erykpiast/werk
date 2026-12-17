// ui-board/02 step 02.1: one plan card from the first second to the end.
import { assert, browser, check, planScript, project, startServer, until } from "./lib";

check("02.1", async () => {
  const p = project();
  const server = await startServer(p);
  const b = await browser();
  try {
    p.play(planScript("ui-board", 8000));
    const plan = p.spawn("plan", "ui-board");
    await until("plan_stepped", () => p.events().some((e) => e.type === "plan_stepped"));

    const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`${server.url}/board`);
    const card = page.locator('[data-plan-card="ui-board"]');
    await card.waitFor({ timeout: 15000 });
    assert((await page.locator("[data-plan-card]").count()) === 1, "one plan card while planning");
    // The card sits above the board columns.
    const cardBox = (await card.boundingBox())!;
    const colBox = (await page.locator('[data-view="board"]').boundingBox())!;
    assert(cardBox.y + cardBox.height <= colBox.y + 1, "plan card is above the columns");
    const text = await card.innerText();
    assert(text.includes("ui-board"), `card names ui-board: ${text}`);
    assert(text.includes("creating"), `card says creating: ${text}`);
    assert(/spec writer|ticket writer|placing the tickets/.test(text), `card shows step: ${text}`);

    // The plan ends ok and the tickets are placed.
    const code = await plan.exited;
    assert(code === 0, `plan exit ${code}: ${await new Response(plan.stderr).text()}`);
    await page.waitForFunction(
      () =>
        document.querySelector('[data-plan-card="ui-board"]')?.getAttribute("data-plan-state") ===
        "building",
      undefined,
      { timeout: 15000 },
    );
    const building = await card.innerText();
    assert(building.includes("building"), `says building: ${building}`);
    assert(/2 tickets/.test(building), `shows ticket count: ${building}`);
    assert((await page.locator("[data-plan-card]").count()) === 1, "still one card");

    // At the minimum pane width the card is at most four lines high.
    await page.setViewportSize({ width: 320, height: 900 });
    const lines = await card.evaluate((el) => {
      const lh = Number.parseFloat(getComputedStyle(el).lineHeight) || 20;
      // Count visible text lines from the height of the card minus its padding.
      const cs = getComputedStyle(el);
      const inner =
        el.getBoundingClientRect().height -
        Number.parseFloat(cs.paddingTop) -
        Number.parseFloat(cs.paddingBottom);
      return { lines: inner / lh, inner, lh };
    });
    assert(lines.lines <= 4.5, `card has at most four lines: ${JSON.stringify(lines)}`);
    await page.setViewportSize({ width: 1400, height: 900 });

    // Every ticket done: the run has not ended -> final check.
    const ids = p
      .events()
      .filter((e) => e.type === "ticket_planned")
      .map((e) => e.id as string);
    assert(ids.length === 2, `two tickets planned: ${ids}`);
    p.append({
      type: "run_started",
      run: "run-ui-board",
      subtree: "ui-board",
      pid: process.pid,
      stamp: { commit: "c" },
    });
    for (const id of ids) {
      for (const to of ["building", "merging", "done"]) {
        p.append({ type: "ticket_moved", id, to, reason: "go" });
      }
    }
    await page.waitForFunction(
      () =>
        document.querySelector('[data-plan-card="ui-board"]')?.getAttribute("data-plan-state") ===
        "final check",
      undefined,
      { timeout: 15000 },
    );
    assert((await card.innerText()).includes("final check"), "says final check");

    p.append({ type: "run_ended", run: "run-ui-board", how: "finished", reason: "all done" });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-plan-card="ui-board"]')?.getAttribute("data-plan-state") ===
        "done",
      undefined,
      { timeout: 15000 },
    );
    assert((await card.innerText()).includes("done"), "says done");
  } finally {
    await b.close();
    await server.stop();
    p.done();
  }
});
