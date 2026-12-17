// ui-board/04 step 04.4: a Build press from a page with no valid token is refused beside the button, with no plan card and no run.
import { assert, browser, check, decided, setTarget, planScript, withProject } from "./build-lib";

check("04.4", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      setTarget(p);
      p.play(planScript("login", 3000));
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      // The page loads without the token meta tag, as a page from another server would.
      await page.route(`${server.url}/map/**`, async (route) => {
        const res = await route.fetch();
        const body = (await res.text()).replace(/<meta[^>]*name="werk-token"[^>]*>/g, "");
        await route.fulfill({ response: res, body });
      });
      await page.goto(`${server.url}/map/login`);
      assert((await page.locator('meta[name="werk-token"]').count()) === 0, "the page has no token");
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      assert(await build.isEnabled(), "Build is enabled");
      await build.click();
      const err = page.locator('[data-part="build"] [data-part="error"]');
      await err.waitFor({ timeout: 10000 });
      assert((await err.innerText()).trim().length > 0, "a refusal message shows beside Build");
      await Bun.sleep(3500);
      await page.goto(`${server.url}/board`);
      await page.locator("[data-column]").first().waitFor({ timeout: 20000 });
      assert((await page.locator("[data-plan-card]").count()) === 0, "no plan card");
      assert(p.events().filter((e) => e.type === "plan_started" || e.type === "run_started").length === 0, "no plan or run started");
    });
  } finally {
    await b.close();
  }
});
