import { expect, test } from "bun:test";
import { addProject, card, withHome, withMap, withServer, withTab, werk } from "./bind2-lib.ts";

test("12.4 adding a card updates an open page", () =>
  withMap((dir) =>
    withHome(async (home) => {
      await card(dir, "first-card", "First card");
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("First card").first().waitFor({ timeout: 3000 });
          await page.locator("textarea").first().fill("an unsent draft", { timeout: 3000 });
          expect((await werk(dir, "add", "new-card", "--title", "A brand new card")).code).toBe(0);
          await page.getByText("A brand new card").first().waitFor({ timeout: 5000 });
          expect(await page.locator("textarea").first().inputValue()).toBe("an unsent draft");
        });
      });
    }),
  ));
