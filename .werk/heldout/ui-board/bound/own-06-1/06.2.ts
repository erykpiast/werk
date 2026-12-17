// ui-board/06 step 06.2: a person stops the merge loop of a plan-with-run process; the plan card shows stopped by a person and no further ticket starts building.
import { assert, browser, check, decided, setTarget, withProject } from "./build-lib";
import { drawerText, pressStop, stopOf, text, waitState, slowBuilders } from "./stop-lib";

check("06.2", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      setTarget(p);
      p.play(slowBuilders("login"));
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${server.url}/map/login`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      await build.click();
      await page.goto(`${server.url}/board`);
      await waitState(page, "login", "building", 60000);
      await stopOf(page, "login").waitFor({ timeout: 10000 });
      const run = await (async () => {
        for (let i = 0; i < 100; i++) {
          const r = p.events().find((e) => e.type === "run_started");
          if (r) return r;
          await Bun.sleep(200);
        }
        return undefined;
      })();
      assert(run, "the merge loop (a run) started");
      await pressStop(page, "login", "stop");
      await waitState(page, "login", "stopped", 30000);
      const t = await text(page, "login");
      assert(t.includes("stopped by a person"), `card shows the reason: ${t}`);
      assert((await stopOf(page, "login").count()) === 0, "no stop control once stopped");
      const ended = p.events().find((e) => e.type === "run_ended");
      assert(ended?.how === "stopped" && ended.reason === "stopped by a person", `run end: ${JSON.stringify(ended)}`);
      const before = p.events().filter((e) => e.type === "ticket_moved" && e.to === "building").length;
      await Bun.sleep(4000);
      const after = p.events().filter((e) => e.type === "ticket_moved" && e.to === "building").length;
      assert(after === before, `no further ticket starts building: ${before} -> ${after}`);

      const d = await drawerText(page, "login", /stopped by a person/);
      assert(d.opened, "a click on the plan card opens a drawer");
      assert(d.ok, `the drawer shows the run ended stopped by a person: ${d.shown}`);
    });
  } finally {
    await b.close();
  }
});
