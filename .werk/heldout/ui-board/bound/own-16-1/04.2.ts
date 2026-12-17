// ui-board/04 step 04.2: Build is visible, grey and cannot be pressed when a card the subtree depends on is open; the blocker is a link that opens its card.
import { assert, browser, check, decided, link, openCard, withProject } from "./build-lib";

const TITLE = "Mail bounces unsubscribe the address";

check("04.2", async () => {
  const b = await browser();
  try {
    await withProject(async (p, servers) => {
      openCard(p, "bounces", TITLE, "ui-map");
      decided(p, "app-part", "A part of the app", "app");
      link(p, "app-part", "bounces");
      const server = await servers.start();
      const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
      await page.goto(`${server.url}/map/app`);
      const build = page.locator('[data-part="build"] [data-action="build"]');
      await build.waitFor({ timeout: 20000 });
      assert(await build.isVisible(), "Build is visible");
      assert(await build.isDisabled(), "Build is disabled");
      const a = page.locator('[data-part="build"] a[data-blocker="bounces"]');
      assert((await a.count()) === 1, "the blocker is a link");
      const text = await a.innerText();
      const named = `${text} | ${(await a.getAttribute("title")) ?? ""}`;
      await a.click();
      await page.waitForURL(/\/map\/bounces/, { timeout: 10000 });
      await page.getByText(TITLE).first().waitFor({ timeout: 10000 });
      assert(text.includes(TITLE), `the link names the card by its title; link text and title: ${named}`);
    });
  } finally {
    await b.close();
  }
});
