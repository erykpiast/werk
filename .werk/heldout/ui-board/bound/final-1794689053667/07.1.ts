// ui-board/07 step 07.1: a click on a plan card opens a drawer under the board with both writers' logs, the spec, three tickets and the end; a ticket click opens it; at the narrowest pane in dark mode the drawer stays whole.
import {
  assert,
  browser,
  check,
  drawerOf,
  finishedPlan,
  planCardOf,
  problems,
  withServer,
} from "./plan-drawer-lib";

check("07.1", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      finishedPlan(p);
      const page = await b.newPage({ viewport: { width: 1800, height: 1000 } });
      await page.goto(`${url}/board`);
      const card = planCardOf(page, "app");
      await card.waitFor({ timeout: 20000 });
      await card.locator('[data-part="plan-open"]').click();
      const d = drawerOf(page);
      await d.waitFor({ timeout: 20000 });
      const where = await page.evaluate(() => {
        const cols = [...document.querySelectorAll("[data-column]")].map(
          (e) => e.getBoundingClientRect().bottom,
        );
        const dr = document.querySelector('[data-part="plan-drawer"]')?.getBoundingClientRect();
        return { colsBottom: Math.max(...cols), top: dr?.top ?? 0 };
      });
      assert(
        where.top >= where.colsBottom - 1,
        `drawer is under the board: ${JSON.stringify(where)}`,
      );
      const spec = await d.locator('[data-log="spec-writer"]').innerText();
      assert(
        spec.includes("spec writer line one") && spec.includes("spec writer line two"),
        `spec writer lines: ${spec}`,
      );
      const tix = await d.locator('[data-log="ticket-writer"]').innerText();
      assert(tix.includes("ticket writer line one"), `ticket writer lines: ${tix}`);
      assert(
        (await d.locator('[data-part="spec-text"]').innerText()).includes(
          "The spec text of the plan.",
        ),
        "spec text",
      );
      const items = d.locator("[data-plan-ticket]");
      assert((await items.count()) === 3, `three tickets: ${await items.count()}`);
      const end = await d.locator('[data-part="plan-end"]').innerText();
      assert(/ok/i.test(end) && end.includes("every check passed"), `ended ok: ${end}`);
      await items.nth(1).locator("a").click();
      await page.waitForURL(/\/board\/app%2F2$/, { timeout: 10000 });
      await page.getByText("Second plan ticket").first().waitFor({ timeout: 10000 });

      await page.setViewportSize({ width: 800, height: 900 });
      await page.emulateMedia({ colorScheme: "dark" });
      await page.goto(`${url}/board`);
      await planCardOf(page, "app").waitFor({ timeout: 20000 });
      const w = (await page.locator('[data-pane="left"]').boundingBox())?.width;
      assert(w === 480, `pane at minimum: ${w}`);
      await planCardOf(page, "app").locator('[data-part="plan-open"]').click();
      await drawerOf(page).waitFor({ timeout: 20000 });
      await drawerOf(page).locator("[data-plan-ticket]").first().waitFor({ timeout: 20000 });
      assert(
        (await drawerOf(page).locator("[data-plan-ticket]").count()) === 3,
        "tickets in the narrow drawer",
      );
      const m = await problems(page);
      assert(m.length === 0, `dark narrow drawer: ${m.join("; ")}`);
    });
  } finally {
    await b.close();
  }
});
