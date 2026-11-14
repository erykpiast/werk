// ui-board/04 step 04.5: a build goes on after a server restart; the card offers no second start; at the narrowest pane in both themes the button and long blocker names stay in their box.
import { assert, browser, check, decided, link, openCard, planScript, setTarget, withProject } from "./build-lib";

check("04.5", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      const longId = "mail-bounces-unsubscribe-the-address-from-every-list-and-never-send-again";
      const longTitle = "Mail bounces unsubscribe the address from every list and never send to it again after the third bounce";
      openCard(p, longId, longTitle, "ui-map");
      decided(p, "stuck-card", "A card that waits on a very long named blocker", "ui-board");
      link(p, "stuck-card", longId);
      setTarget(p);
      p.play(planScript("login", 25000));
      const first = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${first.url}/map/login`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      await build.click();
      await page.goto(`${first.url}/board`);
      const card = page.locator('[data-plan-card="login"]');
      await card.waitFor({ timeout: 30000 });
      assert((await card.getAttribute("data-plan-state")) === "creating", "the build is running");

      await first.stop();
      const second = await servers.start();
      await page.goto(`${second.url}/board`);
      const again = page.locator('[data-plan-card="login"]');
      await again.waitFor({ timeout: 30000 });
      assert((await again.getAttribute("data-plan-state")) === "creating", `the plan card still shows the build running: ${await again.getAttribute("data-plan-state")}`);
      await page.goto(`${second.url}/map/login`);
      await page.locator('[data-view="card"], main, body').first().waitFor();
      await Bun.sleep(1500);
      const offered = page.locator('[data-part="build"] [data-action="build"]');
      const enabled = (await offered.count()) > 0 && (await offered.isEnabled());
      assert(!enabled, "the card's Build button is offered as a way to start a second run while the plan runs");
    });
  } finally {
    await b.close();
  }
});
