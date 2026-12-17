// ui-board/15 step 15.4: a ticket no build has started shows no tabs and a designed empty look, in light and dark.
import { assert, browser, check, hoursAgo, planAt, rgb, ticketUrl, withServer } from "./pass-tabs-lib";

const lum = ([r, g, b]: number[]) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r as number) + 0.7152 * f(g as number) + 0.0722 * f(b as number);
};

check("15.4", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "Not started", [], hoursAgo(1));
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      for (const mode of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: mode });
        await page.goto(ticketUrl(url, "app/1"));
        const empty = page.locator('[data-part="passes-empty"]');
        await empty.waitFor({ timeout: 20000 });
        assert((await page.locator('[data-part="pass-tabs"], [data-part="pass-tab"], [role="tablist"]').count()) === 0, `${mode}: no row of tabs`);
        assert(((await empty.innerText()).trim().length ?? 0) > 0, `${mode}: the empty look says something`);
        const s = await empty.evaluate((e) => {
          const c = getComputedStyle(e);
          let bg = "rgba(0, 0, 0, 0)"; let n: Element | null = e;
          while (n && /rgba\(.*, 0\)|transparent/.test(bg)) { bg = getComputedStyle(n).backgroundColor; n = n.parentElement; }
          const r = e.getBoundingClientRect();
          return { color: c.color, bg, border: c.borderTopStyle, w: r.width, h: r.height };
        });
        const ratio = (Math.max(lum(rgb(s.color)), lum(rgb(s.bg))) + 0.05) / (Math.min(lum(rgb(s.color)), lum(rgb(s.bg))) + 0.05);
        assert(s.w > 50 && s.h > 20 && s.border !== "none", `${mode}: designed box: ${JSON.stringify(s)}`);
        assert(ratio >= 3, `${mode}: readable, contrast ${ratio.toFixed(2)}: ${JSON.stringify(s)}`);
      }
    });
  } finally {
    await b.close();
  }
});
