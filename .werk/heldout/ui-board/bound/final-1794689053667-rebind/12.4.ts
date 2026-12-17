// ui-board/12 step 12.4: a ticket with no blocker shows an empty slot, and the rail stays in view while the wide pane scrolls.
import { buildStart, livePid, move, plan, redPass } from "./card-lib";
import { assert, browser, check, file, withServer, writeTicketFile } from "./ticket-lib";

check("12.4", async () => {
  const b = await browser();
  const live = livePid();
  try {
    await withServer(async (p, url) => {
      p.append(plan("app/30", "A ticket with no blocker"));
      writeTicketFile(p, "app/30", file("A ticket with no blocker", { criteria: ["The brief criterion is shown", "Another criterion"] }));
      p.append(move("app/30", "building"));
      for (let k = 1; k <= 8; k++) {
        const build = `b30-${k}`;
        p.append(buildStart(build, "app/30", live.pid));
        for (let n = 1; n <= 3; n++) p.append(redPass(build, n));
        p.append({ type: "build_ended", build, result: "capped", reason: "cap reached" });
      }
      const page = await b.newPage({ viewport: { width: 1400, height: 360 } });
      await page.goto(`${url}/board/${encodeURIComponent("app/30")}`);
      const view = page.locator('[data-view="ticket"]');
      await view.waitFor({ timeout: 20000 });
      const left = await view.locator('[data-part="blocked-by"] [data-part="empty-slot"]').innerText();
      assert(left.trim() === "none", `left slot: ${left}`);
      assert((await view.locator('[data-part="blocked-by"] [data-ticket-chip]').count()) === 0, "no blocker chip");
      const tabs = await view.locator('[data-part="pass-tab"]').count();
      assert(tabs >= 10, `a long list of passes: ${tabs}`);
      // The pane that holds the view scrolls; scroll it to its end.
      await page.evaluate(() => {
        let el = document.querySelector('[data-part="wide-pane"]')?.parentElement as HTMLElement | null;
        while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
        el?.scrollTo(0, el.scrollHeight);
      });
      await page.waitForTimeout(300);
      const state = await page.evaluate(() => {
        const vh = window.innerHeight;
        const inView = (sel: string) => {
          const el = document.querySelector(sel) as HTMLElement | null;
          if (!el) return "missing";
          const r = el.getBoundingClientRect();
          const rail = document.querySelector('[data-part="rail"]') as HTMLElement;
          const rr = rail.getBoundingClientRect();
          return r.width > 0 && r.top >= rr.top - 1 && r.bottom <= rr.bottom + 1 && r.top >= 0 && r.bottom <= vh + 1;
        };
        const wide = document.querySelector('[data-part="wide-pane"]') as HTMLElement;
        return {
          scrollY: (() => { let el = document.querySelector('[data-part="wide-pane"]')?.parentElement as HTMLElement | null; while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement; return el ? el.scrollTop : 0; })(),
          brief: inView('[data-part="rail"] [data-part="brief"]'),
          criteria: inView('[data-part="rail"] [data-part="criteria"]'),
          statusIn: !!wide.querySelector('[data-part="status-line"]'),
          passesIn: !!wide.querySelector('[data-part="pass-tabs"]'),
          railText: (document.querySelector('[data-part="rail"]') as HTMLElement).innerText,
        };
      });
      assert(state.scrollY > 0, `the page scrolled: ${state.scrollY}`);
      assert(state.brief === true, `the brief is in view: ${state.brief}`);
      assert(state.criteria === true, `the criteria are in view: ${state.criteria}`);
      assert(state.railText.includes("The brief criterion is shown"), "rail text has the criterion");
      assert(state.statusIn && state.passesIn, `status line and passes in the wide pane: ${JSON.stringify(state)}`);
    });
  } finally {
    live.stop();
    await b.close();
  }
});
