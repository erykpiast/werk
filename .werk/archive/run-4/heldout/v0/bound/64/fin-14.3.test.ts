import { expect, test } from "bun:test";
import { addProject, card, ok, withHome, withMap, withServer, withTab } from "./bind2-lib.ts";

test("14.3 card ids link only when the map can open the card", () =>
  withMap((dir) =>
    withHome(async (home) => {
      await card(dir, "ui-render", "Render markdown");
      await card(dir, "map-remove", "To be removed");
      await ok(dir, "discard", "map-remove"); // the card leaves the map (a ghost is discarded)
      await card(dir, "reader", "Reader card", "--body", "See ui-render, #what, what, and map-remove.");
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("Reader card").first().click({ timeout: 3000 });
          const link = page.locator("a:has-text('#ui-render')").first();
          await link.waitFor({ timeout: 3000 });
          expect(await link.evaluate((a) => getComputedStyle(a).fontFamily)).toMatch(/mono/i);
          const what = page.locator("a:has-text('#what')").first();
          expect(await what.count()).toBe(1);
          expect(await what.evaluate((a) => getComputedStyle(a).fontFamily)).toMatch(/mono/i);
          expect(await page.locator("a", { hasText: /^what$/ }).count()).toBe(0);
          expect(await page.locator("a:has-text('map-remove')").count()).toBe(0);
          await link.click();
          await page.getByText("Render markdown").first().waitFor({ timeout: 3000 });
          expect(page.url()).toContain("ui-render");
        });
      });
    }),
  ));
