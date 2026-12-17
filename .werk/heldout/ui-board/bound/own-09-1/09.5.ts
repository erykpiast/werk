// ui-board/09 step 09.5: the marker is visible on the root card in the light and the dark theme. The repository holds no saved screenshot of it, so the test saves one per theme and checks that they are real images.
import { mkdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, browser, check, creatingPlan, marker, withServer } from "./marker-lib";

check("09.5", async () => {
  const b = await browser();
  const shots = join(tmpdir(), `werk-held-shots-${process.pid}`);
  mkdirSync(shots, { recursive: true });
  try {
    await withServer(async (p, url) => {
      creatingPlan(p);
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto(`${url}/map/app`);
      await marker(page).waitFor({ timeout: 20000 });
      const sizes: number[] = [];
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(300);
        const box = await marker(page).boundingBox();
        assert(box && box.width > 20 && box.height > 8, `${scheme}: marker box ${JSON.stringify(box)}`);
        assert(await marker(page).isVisible(), `${scheme}: marker not visible`);
        const colours = await marker(page).evaluate((el) => {
          const s = getComputedStyle(el);
          let bg = "";
          for (let n: Element | null = el; n; n = n.parentElement) {
            const c = getComputedStyle(n).backgroundColor;
            if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") { bg = c; break; }
          }
          return { fg: getComputedStyle(el).color, bg, op: s.opacity };
        });
        assert(colours.fg !== colours.bg && colours.op !== "0", `${scheme}: ${JSON.stringify(colours)}`);
        const file = join(shots, `marker-${scheme}.png`);
        await page.screenshot({ path: file, clip: { x: Math.max(0, box.x - 20), y: Math.max(0, box.y - 20), width: box.width + 40, height: box.height + 40 } });
        sizes.push(statSync(file).size);
      }
      assert(sizes.every((s) => s > 200), `screenshots: ${sizes}`);
    });
  } finally {
    await b.close();
  }
});
