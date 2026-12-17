// ui-board/04 step 04.5: a pressed build survives a server restart and its Build button offers no second run; the button and blocker names stay in their box at the narrowest map pane in both themes.
import { assert, browser, check, decided, link, openCard, setTarget, until, withProject } from "./build-lib";

const LONG = "Mail bounces from every provider unsubscribe the address after supercalifragilisticexpialidocious_unbroken_identifier_that_is_very_long";

check("04.5", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      decided(p, "login", "Login by magic link", "app");
      openCard(p, "bounces", LONG, "ui-map");
      openCard(p, "bounces2", `${LONG} second`, "ui-map");
      decided(p, "app-part", "A part of the app", "ui-board");
      link(p, "app-part", "bounces");
      link(p, "app-part", "bounces2");
      setTarget(p);
      const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
      const edit = (path: string, content: string) => ({ edit: { path, content } });
      const tk = (cites: string) =>
        `title: A thing\ncites: ${cites}\nblocked_by: \nstories: 1\ntouches: thing\n\n## What to build\n\nA thing.\n\n## Acceptance criteria\n\n- [ ] Works.\n\n## Checks\n\n- \`make test\`\n`;
      const reply = [edit("tickets/01-thing.md", tk("login")), edit("answers.json", "[]"), edit("dropped.json", "[]"), { event: result }];
      p.play({
        roles: {
          "spec-writer": { replies: [[edit("spec.md", "## User stories\n\n1. As a person, I want the thing\n"), edit("answers.json", "[]"), { event: result }]] },
          "ticket-writer": { replies: [reply, reply, reply] },
          builder: { replies: Array.from({ length: 6 }, () => [{ sleep: 600000 }, { event: result }]) },
        },
      });
      let server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${server.url}/map/login`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      await build.click();
      await until("the run started", () => p.events().some((e) => e.type === "run_started" && e.subtree === "login"), 60000);
      await page.goto(`${server.url}/board`);
      const card = page.locator('[data-plan-card="login"]');
      await card.waitFor({ timeout: 30000 });
      await until("the plan card shows building", async () => (await card.getAttribute("data-plan-state")) === "building", 60000);
      const runs = () => p.events().filter((e) => e.type === "run_started" && e.subtree === "login").length;
      assert(runs() === 1, `one run: ${runs()}`);

      await server.stop();
      server = await servers.start();
      const page2 = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page2.goto(`${server.url}/board`);
      const card2 = page2.locator('[data-plan-card="login"]');
      await card2.waitFor({ timeout: 30000 });
      const state = await card2.getAttribute("data-plan-state");
      assert(state === "building", `the plan card still shows the build running: ${state}`);
      await page2.goto(`${server.url}/map/login`);
      await page2.getByText("Login by magic link").first().waitFor({ timeout: 20000 });
      await Bun.sleep(1500);
      const btn = page2.locator('[data-part="build"] [data-action="build"]');
      const offered = (await btn.count()) > 0 && (await btn.first().isEnabled());
      assert(!offered, "the Build button is not offered as a way to start a second run");
      assert(runs() === 1, `still one run: ${runs()}`);

      // Narrow pane at its minimum width, in both themes.
      await page2.setViewportSize({ width: 800, height: 900 });
      await page2.goto(`${server.url}/map/app-part`);
      const part = page2.locator('[data-part="build"]');
      await part.waitFor({ timeout: 20000 });
      await page2.locator('[data-part="build-blockers"]').waitFor({ timeout: 20000 });
      const left = await page2.evaluate(() => (document.querySelector('[data-pane="left"]') as HTMLElement).offsetWidth);
      assert(left === 480, `the map pane is at its minimum width: ${left}`);
      for (const scheme of ["light", "dark"] as const) {
        await page2.emulateMedia({ colorScheme: scheme });
        const r = await page2.evaluate(() => {
          const box = document.querySelector('[data-part="build"]') as HTMLElement;
          const pane = document.querySelector('[data-pane="left"]') as HTMLElement;
          const bb = box.getBoundingClientRect();
          const pb = pane.getBoundingClientRect();
          const out: string[] = [];
          if (bb.left < pb.left - 1 || bb.right > pb.right + 1) out.push(`box outside pane ${bb.left}-${bb.right} vs ${pb.left}-${pb.right}`);
          for (const el of box.querySelectorAll("*")) {
            const r = el.getBoundingClientRect();
            if (r.width === 0) continue;
            if (r.left < bb.left - 1 || r.right > bb.right + 1) out.push(`${el.tagName}[${el.getAttribute("data-blocker") ?? el.getAttribute("data-part") ?? ""}] ${r.left}-${r.right} outside ${bb.left}-${bb.right}`);
          }
          if (box.scrollWidth > box.clientWidth + 1) out.push(`box scrolls: ${box.scrollWidth} > ${box.clientWidth}`);
          const names = box.querySelectorAll("[data-blocker]").length;
          return { out, names, button: !!box.querySelector('[data-action="build"]') };
        });
        assert(r.button && r.names === 2, `button and both blockers show in ${scheme}: ${JSON.stringify(r)}`);
        assert(r.out.length === 0, `inside the box in ${scheme}: ${r.out.join("; ")}`);
      }
    });
  } finally {
    await b.close();
  }
});
