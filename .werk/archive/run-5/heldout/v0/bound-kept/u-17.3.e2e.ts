import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("17.3 a reload on a card address shows the same card", async ({ page, context }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "kid", { title: "Kid card", why: "A child of what." });
		await page.goto(`${s.url}/p/proj/`);
		await page.locator('[data-column="what"]').getByRole("link", { name: "Kid card" }).click();
		await expect(page).toHaveURL(`${s.url}/p/proj/map/kid`);
		await page.reload();
		await expect.soft(page, "same address after reload").toHaveURL(`${s.url}/p/proj/map/kid`);
		await expect.soft(page.getByRole("heading", { name: "Kid card" })).toBeVisible();
		await expect.soft(page.getByText("A child of what.")).toBeVisible();
		const tab = await context.newPage();
		await tab.goto(`${s.url}/p/proj/`);
		await expect.soft(tab.locator('[data-column="what"]'), "new tab shows home").toBeVisible();
		await expect.soft(tab.locator('[data-column="how"]')).toBeVisible();
	} finally {
		s.cleanup();
	}
});
