// ui-board/04 step 04.3: a Build press during a run on a parent is refused with the message Resume gives, starts nothing and leaves the running plan card alone.
import { assert, browser, check, decided, livePid, planEnd, planStart, runStart, setTarget, withProject } from "./build-lib";

check("04.3", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      setTarget(p);
      p.append(planStart("p1", "app", live.pid), planEnd("p1"), runStart("r1", "app", live.pid, "p1"));
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${server.url}/board`);
      const card = page.locator('[data-plan-card="app"]');
      await card.waitFor({ timeout: 20000 });
      const before = await card.innerText();
      const beforeState = await card.getAttribute("data-plan-state");
      const eventsBefore = p.events().length;
      await page.goto(`${server.url}/map/login`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      await build.click();
      const err = page.locator('[data-part="build"] [data-part="error"]');
      await err.waitFor({ timeout: 10000 });
      const shown = (await err.innerText()).trim();
      assert(shown.length > 0, "a refusal message shows beside Build");
      // The message that Resume and Restart give in this case: the answer of their routes with the page's token.
      const token = await page.locator('meta[name="werk-token"]').getAttribute("content");
      const answer = async (path: string) => {
        const r = await fetch(`${server.url}${path}`, { method: "POST", headers: { "x-werk-token": token as string } });
        return ((await r.json()) as { error?: string }).error ?? "";
      };
      const resume = await answer("/api/subtree-resume/login");
      const restart = await answer("/api/subtree-restart/login");
      assert(resume.length > 0 && resume === restart, `Resume and Restart agree: ${resume} | ${restart}`);
      assert(shown === resume, `Build shows the same message as Resume.\nBuild:  ${shown}\nResume: ${resume}`);
      assert(p.events().length === eventsBefore, "no new event on the board log");
      await page.goto(`${server.url}/board`);
      const after = page.locator('[data-plan-card="app"]');
      await after.waitFor({ timeout: 20000 });
      assert((await after.innerText()) === before && (await after.getAttribute("data-plan-state")) === beforeState, "the plan card does not change");
    });
  } finally {
    live.stop();
    await b.close();
  }
});
