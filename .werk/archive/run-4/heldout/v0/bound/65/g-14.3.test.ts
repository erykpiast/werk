import { expect, test } from "bun:test";
import { addProject, card, ok, withHome, withMap, withServer, withTab } from "./g-lib.ts";

test("14.3 card ids link only when the map can open the card", () =>
  withMap(async (dir) => {
    await card(dir, "ui-render", "Render the page");
    await card(dir, "what-else", "A card that has its own title", "--body", "x");
    await card(dir, "map-remove", "A card that leaves");
    await ok(dir, "accept", "map-remove", "--actor", "you");
    await ok(dir, "remove", "map-remove");
    await card(dir, "reader", "The card with the reading", "--body", "See ui-render, #what, what, and map-remove.");
    await withHome((home) =>
      withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("The card with the reading").first().click({ timeout: 3000 });
          const link = (name: string) => page.locator("a", { hasText: new RegExp(`^#${name}$`) });
          await link("ui-render").first().waitFor({ timeout: 3000 });
          expect(await link("ui-render").first().locator("xpath=descendant-or-self::code").count()).toBeGreaterThan(0);
          expect(await link("what").count()).toBe(1);
          expect(await page.locator("a", { hasText: /^what$/ }).count()).toBe(0);
          expect(await page.locator("a", { hasText: /map-remove/ }).count()).toBe(0);
          await link("ui-render").first().click();
          await page.getByText("Render the page").first().waitFor({ timeout: 3000 });
        });
      }),
    );
  }));
