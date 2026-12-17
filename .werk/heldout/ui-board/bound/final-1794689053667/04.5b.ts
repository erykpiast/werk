// ui-board/04 step 04.5 (second half): at the narrowest pane, in light and dark, the Build button and long blocker names stay inside their box.
import { assert, browser, check, decided, link, openCard, withProject } from "./build-lib";

check("04.5b", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      const longId = "mail-bounces-unsubscribe-the-address-from-every-list-and-never-send-again";
      const longTitle = "Mail bounces unsubscribe the address from every list and never send to it again after the third bounce";
      openCard(p, longId, longTitle, "ui-map");
      decided(p, "stuck-card", "A card that waits on a very long named blocker", "ui-board");
      link(p, "stuck-card", longId);
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 800, height: 900 } });
      await page.addInitScript(() => localStorage.setItem("werk.chat-width", "320"));
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(`${server.url}/map/stuck-card`);
        const box = page.locator('[data-part="build"]');
        await box.waitFor({ timeout: 20000 });
        await page.locator('[data-part="build"] a[data-blocker]').waitFor();
        const left = await page.evaluate(() => (document.querySelector('[data-pane="left"]') as HTMLElement).offsetWidth);
        assert(left === 480, `the map pane is at its minimum width: ${left}`);
        const r = await page.evaluate(() => {
          const c = document.querySelector('[data-part="build"]') as HTMLElement;
          const pane = document.querySelector('[data-pane="left"]') as HTMLElement;
          const cb = c.getBoundingClientRect();
          const pb = pane.getBoundingClientRect();
          const parts = [...c.querySelectorAll('[data-action="build"], [data-part="build-blockers"], a[data-blocker]')].map((el) => {
            const b = el.getBoundingClientRect();
            return { part: el.getAttribute("data-part") ?? el.getAttribute("data-action") ?? "a", l: b.left, r: b.right, w: b.width };
          });
          return { c: { l: cb.left, r: cb.right }, pane: { l: pb.left, r: pb.right }, parts, over: c.scrollWidth > c.clientWidth + 1, paneOver: pane.scrollWidth > pane.clientWidth + 1 };
        });
        assert(r.parts.length >= 3, "the button and blocker parts exist");
        for (const part of r.parts) {
          assert(part.l >= r.c.l - 1 && part.r <= r.c.r + 1, `${scheme}: ${part.part} stays inside its box: ${JSON.stringify(r)}`);
          assert(part.r <= r.pane.r + 1, `${scheme}: ${part.part} stays inside the pane: ${JSON.stringify(r)}`);
        }
        assert(!r.over && !r.paneOver, `${scheme}: nothing scrolls sideways: ${JSON.stringify(r)}`);
      }
    });
  } finally {
    await b.close();
  }
});
