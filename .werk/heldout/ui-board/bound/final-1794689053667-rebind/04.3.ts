// ui-board/04 step 04.3: a Build press during a run on a parent is refused beside the button, with the message that Resume and Restart show.
import { assert, browser, check, decided, livePid, runStart, until, withProject } from "./build-lib";

check("04.3", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      p.append({ type: "ticket_planned", id: "app/1", title: "A ticket", blocked_by: [], cards: {} });
      p.append(runStart("run-app-1", "app", live.pid));
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${server.url}/board`);
      const card = page.locator('[data-plan-card="app"]');
      await card.waitFor({ timeout: 30000 });
      const stateBefore = await card.getAttribute("data-plan-state");
      const eventsBefore = p.events().length;
      await page.goto(`${server.url}/map/login`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      // The press: a click on the button, as a person does it.
      await build.click({ force: true, timeout: 5000 });
      const box = page.locator('[data-part="build"]');
      const refusal = box.locator('[data-part="error"], [data-part="blocked-by"]').first();
      await refusal.waitFor({ timeout: 10000 });
      const text = (await refusal.innerText()).trim();
      assert(text.length > 0, "the refusal message is empty");
      // Resume and Restart on the card of the running subtree show the same message.
      await page.goto(`${server.url}/map/app`);
      const resume = page.locator('[data-part="subtree-run"] [data-action="resume"]');
      await resume.waitFor({ timeout: 20000 });
      await resume.click({ force: true, timeout: 5000 }).catch(() => {});
      await page.locator('[data-part="subtree-run"] [data-action="restart"]').click({ force: true, timeout: 5000 }).catch(() => {});
      const other = page.locator('[data-part="subtree-run"] [data-part="blocked-by"], [data-part="subtree-run"] [data-part="error"]').first();
      await other.waitFor({ timeout: 10000 });
      const otherText = (await other.innerText()).trim();
      assert(otherText === text, `Build says "${text}", Resume/Restart say "${otherText}"`);
      await Bun.sleep(1500);
      const started = p.events().slice(eventsBefore).filter((e) => e.type === "plan_started" || e.type === "run_started" || e.type === "build_started");
      assert(started.length === 0, `a new process started: ${JSON.stringify(started)}`);
      await page.goto(`${server.url}/board`);
      await card.waitFor({ timeout: 30000 });
      const stateAfter = await card.getAttribute("data-plan-state");
      assert(stateAfter === stateBefore, `plan card changed: ${stateBefore} -> ${stateAfter}`);
      void until;
    });
  } finally {
    live.stop();
    await b.close();
  }
});
