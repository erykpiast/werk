// ui-board/05 step 05.5: at the minimum pane width Resume and Restart… stay whole and the card text stays in its box, in light and dark.
import type { Locator, Page } from "@playwright/test";
import { assert, browser, check, decide, mapCard, planCardOf, planned, withServer } from "./resume-lib";

/** Problems of one card: a control outside the card or the pane, covered, or cut off; or text that spills its box. */
async function problems(page: Page, card: Locator) {
  const pane = await page.locator('[data-pane="left"]').boundingBox();
  return card.evaluate((root, paneBox) => {
    const out: string[] = [];
    const rc = root.getBoundingClientRect();
    for (const name of ["resume", "restart"]) {
      const el = root.querySelector(`[data-action="${name}"]`) as HTMLElement | null;
      if (!el) {
        out.push(`${name} missing`);
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) out.push(`${name} has no size`);
      if (r.left < rc.left - 1 || r.right > rc.right + 1) out.push(`${name} leaves the card: ${r.left}-${r.right} vs ${rc.left}-${rc.right}`);
      if (paneBox && (r.left < paneBox.x - 1 || r.right > paneBox.x + paneBox.width + 1)) out.push(`${name} leaves the pane`);
      if (el.scrollWidth > el.clientWidth + 1) out.push(`${name} text is cut off: ${el.scrollWidth} > ${el.clientWidth}`);
      if (el.scrollHeight > el.clientHeight + 1) out.push(`${name} text is taller than its box`);
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!(top && (el === top || el.contains(top)))) out.push(`${name} is covered`);
    }
    for (const el of Array.from(root.querySelectorAll("*"))) {
      if (!(el instanceof HTMLElement)) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.display === "inline" || el.offsetWidth === 0) continue;
      if (el.scrollWidth > el.clientWidth + 1) {
        const truncates = style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap";
        if (!truncates && !["auto", "scroll"].includes(style.overflowX)) out.push(`<${el.tagName.toLowerCase()} ${el.getAttribute("data-part") ?? ""}> is wider than its box`);
      }
    }
    return out;
  }, pane);
}

check("05.5", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      decide(p, "invoices", "app");
      p.append(planned("invoices/1", "A ready ticket with a title long enough to need wrapping or truncating in the narrow pane"));
      const page = await b.newPage({ viewport: { width: 800, height: 900 } });
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(`${url}/map/invoices`);
        const hero = mapCard(page, "invoices");
        await hero.waitFor({ timeout: 20000 });
        const paneWidth = (await page.locator('[data-pane="left"]').boundingBox())?.width;
        assert(paneWidth === 480, `the pane is at its minimum width 480: ${paneWidth}`);
        const m = await problems(page, hero);
        assert(m.length === 0, `${scheme} map card: ${m.join("; ")}`);
        await page.goto(`${url}/board`);
        const card = planCardOf(page, "invoices");
        await card.waitFor({ timeout: 20000 });
        const pl = await problems(page, card);
        assert(pl.length === 0, `${scheme} plan card: ${pl.join("; ")}`);
      }
    });
  } finally {
    await b.close();
  }
});
