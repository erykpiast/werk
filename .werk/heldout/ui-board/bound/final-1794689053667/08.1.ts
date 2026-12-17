// ui-board/08 step 08.1: a long title keeps the card small: two lines with an ellipsis, the full title on hover, one height.
import { assert, browser, check, until, withBoard, plan } from "./card-lib";

const LONG =
  "The search list shows the number of matches above the list and keeps that count in step with every new filter a person picks from the toolbar";

check("08.1", async () => {
  const b = await browser();
  try {
    await withBoard(async (p, url) => {
      p.append(plan("app/1", LONG), plan("app/2", "Short one"), plan("app/3", "Short two"));
      const page = await b.newPage({ viewport: { width: 1200, height: 800 } });
      await page.goto(`${url}/board`);
      await page.locator('[data-ticket="app/1"]').waitFor({ timeout: 20000 });
      const info = await page.evaluate(() => {
        const t = document.querySelector('[data-ticket="app/1"] [data-part="ticket-title"]') as HTMLElement;
        const cs = getComputedStyle(t);
        const line = Number.parseFloat(cs.lineHeight);
        return {
          clamp: cs.getPropertyValue("-webkit-line-clamp"),
          overflow: cs.overflow,
          h: t.getBoundingClientRect().height,
          line,
          clipped: t.scrollHeight > t.clientHeight + 1,
          text: t.textContent,
        };
      });
      assert(info.text === LONG, "the title text is whole in the DOM");
      assert(info.clamp === "2", `title clamps to two lines: ${JSON.stringify(info)}`);
      assert(info.overflow === "hidden", `title hides the rest: ${JSON.stringify(info)}`);
      assert(info.clipped, `the long title is cut: ${JSON.stringify(info)}`);
      assert(Math.abs(info.h - 2 * info.line) <= 2, `two lines high: ${JSON.stringify(info)}`);
      const card = page.locator('[data-ticket="app/1"]');
      await card.hover();
      const hover = await card.getAttribute("title");
      assert(hover?.includes(LONG), `hover shows the full title: ${hover}`);
      const heights = await page.evaluate(() =>
        [...document.querySelectorAll("[data-ticket]")].map((el) => Math.round(el.getBoundingClientRect().height * 10) / 10),
      );
      assert(heights.length === 3 && new Set(heights).size === 1, `same heights: ${heights}`);
    });
  } finally {
    await b.close();
  }
});
void until;
