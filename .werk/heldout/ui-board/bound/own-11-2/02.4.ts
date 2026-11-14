// ui-board/02 step 02.4: a second plan updates the same card; the name links to the map; the controls stay.
import { assert, browser, check, planScript, project, SPEC, startServer, until } from "./lib";

check("02.4", async () => {
  const p = project();
  const server = await startServer(p);
  const b = await browser();
  try {
    const script = planScript("ui-board") as any;
    const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
    // Launch 1 of the spec writer is the first plan. Launch 2 is the second plan: it pauses, writes a
    // spec and no answer list, so the plan stops.
    script.roles["spec-writer"].replies.push([
      { sleep: 6000 },
      { edit: { path: "spec.md", content: SPEC } },
      { event: result },
    ]);
    p.play(script);
    const first = p.run("plan", "ui-board");
    assert(first.code === 0, `first plan exit ${first.code}: ${first.err}`);
    // A finished run with a digest, so the plan card has a digest to show.
    p.append(
      { type: "run_started", run: "run-ui-board", subtree: "ui-board", pid: process.pid, stamp: { commit: "c" } },
      { type: "run_ended", run: "run-ui-board", how: "finished", reason: "all done" },
      {
        type: "gate_opened", run: "run-ui-board", gate: "G2", subtree: "ui-board", commit: "abc",
        sections: [{ title: "Digest section one", lines: ["a digest line"] }],
      },
    );

    const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(`${server.url}/board`);
    const card = page.locator('[data-plan-card="ui-board"]');
    await card.waitFor({ timeout: 15000 });
    assert((await card.getAttribute("data-plan-state")) === "building", "first plan card shows building");

    const second = p.spawn("plan", "ui-board");
    await page.waitForFunction(
      () => document.querySelector('[data-plan-card="ui-board"]')?.getAttribute("data-plan-state") === "creating",
      undefined,
      { timeout: 20000 },
    );
    assert((await page.locator("[data-plan-card]").count()) === 1, "one plan card, not two");
    assert((await card.innerText()).includes("creating"), "card shows the second plan creating");

    const code = await second.exited;
    assert(code === 2, `second plan stops with exit 2, got ${code}`);
    await page.waitForFunction(
      () => document.querySelector('[data-plan-card="ui-board"]')?.getAttribute("data-plan-state") === "stopped",
      undefined,
      { timeout: 15000 },
    );
    assert((await page.locator("[data-plan-card]").count()) === 1, "still one card after the second plan");

    // The subtree name links to the map with the card in view.
    await card.locator('[data-part="plan-name"]').click();
    await page.waitForURL(/\/map\/ui-board$/, { timeout: 15000 });
    await page.getByText("Subtree ui-board").first().waitFor({ timeout: 15000 });

    // Back on the board: the stopped plan card carries Resume, Restart… and the digest.
    await page.goBack();
    await card.waitFor({ timeout: 15000 });
    assert((await card.getAttribute("data-plan-state")) === "stopped", "card shows stopped after going back");
    const resume = card.locator('[data-action="resume"]');
    const restart = card.locator('[data-action="restart"]');
    const digest = card.locator('[data-part="digest-link"]');
    assert((await resume.count()) === 1, "Resume is on the plan card");
    assert((await restart.count()) === 1, "Restart… is on the plan card");
    assert((await digest.count()) === 1, "the digest link is on the plan card");
    assert((await restart.innerText()).startsWith("Restart"), "Restart… label");

    await digest.click();
    await page.locator('[data-part="digest"]').getByText("Digest section one").waitFor({ timeout: 10000 });

    await restart.click();
    const confirm = page.locator('[data-part="restart-confirm"]');
    await confirm.waitFor({ timeout: 10000 });
    assert((await confirm.innerText()).includes("Restart ui-board?"), "restart asks to confirm");
    assert((await confirm.locator('[data-end="ticket"]').count()) === 2, "restart lists the two unfinished tickets");
    await confirm.locator('[data-answer="cancel"]').click();
    await confirm.waitFor({ state: "detached", timeout: 10000 });

    // Resume sends its write; the project has no target, so the server refuses and says why.
    const posted = page.waitForRequest((r) => r.url().includes("/api/subtree-resume/ui-board") && r.method() === "POST");
    await resume.click();
    await posted;
    await card.locator('[data-part="error"]').waitFor({ timeout: 10000 });
    assert((await card.locator('[data-part="error"]').innerText()).includes("target"), "the refusal is shown");
    void until;
  } finally {
    await b.close();
    await server.stop();
    p.done();
  }
});
