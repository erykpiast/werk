// ui-board/13 step 13.5: the status line stays whole at the minimum pane width, in light and in dark.
import { assert, browser, check, failedTicket, lineOf, ticketUrl, withServer } from "./line-lib";

const lum = ([r, g, b]: number[]) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r as number) + 0.7152 * f(g as number) + 0.0722 * f(b as number);
};
const rgb = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);

check("13.5", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      failedTicket(p, `ui-board-${"a-very-long-card-identifier-".repeat(4)}end`);
      const page = await b.newPage({ viewport: { width: 320, height: 900 } });
      const inside = async (mode: string) => {
        const m = await page.evaluate(() => {
          const line = document.querySelector('[data-part="status-line"]') as HTMLElement;
          const pane = document.querySelector('[data-part="wide-pane"]') as HTMLElement;
          const r = line.getBoundingClientRect();
          const pr = pane.getBoundingClientRect();
          const kids = [...line.querySelectorAll("p")].map((e) => ({ over: e.scrollWidth > e.clientWidth + 1, right: e.getBoundingClientRect().right }));
          const cs = getComputedStyle(line);
          return {
            lineLeft: r.left, lineRight: r.right, paneLeft: pr.left, paneRight: pr.right, width: r.width,
            lineOver: line.scrollWidth > line.clientWidth + 1, kids, docOver: document.documentElement.scrollWidth > window.innerWidth + 1,
            color: cs.color, bg: cs.backgroundColor, role: line.getAttribute("data-role"),
          };
        });
        assert(m.lineLeft >= m.paneLeft - 1 && m.lineRight <= m.paneRight + 1, `${mode}: line inside the pane: ${JSON.stringify(m)}`);
        assert(!m.lineOver && !m.kids.some((k) => k.over || k.right > m.lineRight + 1), `${mode}: text inside its box: ${JSON.stringify(m)}`);
        assert(m.role === "failed", `${mode}: red role: ${m.role}`);
        return m;
      };
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto(ticketUrl(url, "app/1"));
      const l = await lineOf(page);
      assert(l.first.includes("a-very-long-card-identifier"), `first line has the long card id: ${l.first}`);
      await inside("light");
      await page.emulateMedia({ colorScheme: "dark" });
      const d = await inside("dark");
      const [r, g, bl] = rgb(d.color) as [number, number, number];
      assert(r > g + 40 && r > bl + 40, `dark: text is red: ${d.color}`);
      const [a, c] = [lum(rgb(d.color)) + 0.05, lum(rgb(d.bg)) + 0.05];
      const ratio = Math.max(a, c) / Math.min(a, c);
      assert(ratio >= 4.5, `dark: text readable on its box, contrast ${ratio.toFixed(2)}: ${d.color} on ${d.bg}`);
    });
  } finally {
    await b.close();
  }
});
