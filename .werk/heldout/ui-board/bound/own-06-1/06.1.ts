// ui-board/06 step 06.1: a person stops a plan while its agents run; the stop asks first, a decline changes nothing, a confirm ends it stopped and no run starts.
import { assert, browser, check, decided, planScript, setTarget, withProject } from "./build-lib";
import { drawerText, pressStop, stateOf, stopOf, text, waitState } from "./stop-lib";

check("06.1", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      setTarget(p);
      p.play(planScript("login", 60000));
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${server.url}/map/login`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      await build.click();
      await page.goto(`${server.url}/board`);
      await waitState(page, "login", "creating");
      await stopOf(page, "login").waitFor({ timeout: 10000 });

      await stopOf(page, "login").click();
      const confirm = page.locator('[data-part="stop-confirm"]');
      await confirm.waitFor({ timeout: 10000 });
      await confirm.locator('[data-answer="keep"]').click();
      await confirm.waitFor({ state: "detached", timeout: 10000 });
      assert((await stateOf(page, "login")) === "creating", "still creating after a decline");
      assert((await stopOf(page, "login").count()) === 1, "still shows the stop control after a decline");

      await pressStop(page, "login", "stop");
      await waitState(page, "login", "stopped");
      const t = await text(page, "login");
      assert(t.includes("stopped by a person"), `card shows the reason: ${t}`);
      assert((await stopOf(page, "login").count()) === 0, "no stop control once stopped");
      const ev = p.events();
      const end = ev.find((e) => e.type === "plan_ended");
      assert(end?.how === "stopped" && end.reason === "stopped by a person", `plan end: ${JSON.stringify(end)}`);
      await Bun.sleep(3000);
      const after = p.events();
      assert(!after.some((e) => e.type === "run_started"), "no run started");
      assert(!after.some((e) => e.type === "ticket_moved" && e.to === "building"), "no ticket moved to building");
      assert((await page.locator('[data-column="building"] [data-ticket]').count()) === 0, "board shows no building ticket");

      const d = await drawerText(page, "login", /stopped by a person/);
      assert(d.opened, "a click on the plan card opens a drawer");
      assert(d.ok, `the drawer shows the plan ended stopped by a person: ${d.shown}`);
    });
  } finally {
    await b.close();
  }
});
