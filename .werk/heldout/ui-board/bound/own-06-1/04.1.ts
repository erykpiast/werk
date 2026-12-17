// ui-board/04 step 04.1: a decided card shows an enabled Build button; one press shows its plan card above the columns with agents running, and starts one plan only.
import { assert, browser, check, decided, planScript, setTarget, until, withProject } from "./build-lib";

check("04.1", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      setTarget(p);
      p.play(planScript("login", 6000));
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${server.url}/map/login`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      assert(await build.isEnabled(), "the Build button is enabled");
      assert((await build.innerText()).trim() === "Build", "the button says Build");
      await build.click();
      await page.goto(`${server.url}/board`);
      const card = page.locator('[data-plan-card="login"]');
      await card.waitFor({ timeout: 30000 });
      assert((await card.getAttribute("data-plan-state")) === "creating", `agents are running: ${await card.getAttribute("data-plan-state")}`);
      assert((await card.locator('[data-part="pulse"]').count()) === 1, "the live pulse shows");
      const cols = await page.evaluate(() => {
        const c = document.querySelector("[data-column]") as HTMLElement;
        const pc = document.querySelector('[data-plan-card="login"]') as HTMLElement;
        return { col: c.getBoundingClientRect().top, plan: pc.getBoundingClientRect().bottom };
      });
      assert(cols.plan <= cols.col + 1, `the plan card is above the columns: ${JSON.stringify(cols)}`);
      await Bun.sleep(3000);
      const starts = p.events().filter((e) => e.type === "plan_started" && e.subtree === "login");
      assert(starts.length === 1, `one plan started: ${starts.length}`);
      assert(p.events().filter((e) => e.type === "run_started").length === 0, "no run started yet");
      assert((await page.locator('[data-plan-card="login"]').count()) === 1, "one plan card");
      await page.goto(`${server.url}/map/login`);
      void until;
    });
  } finally {
    await b.close();
  }
});
