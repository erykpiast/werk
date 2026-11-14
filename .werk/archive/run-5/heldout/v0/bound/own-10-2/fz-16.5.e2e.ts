import { expect, test } from "@playwright/test";
import { card, multi } from "./fz-lib.ts";

test("16.5 a ghost card is absent from the header", async ({ page }) => {
	const m = await multi(["proj"]);
	try {
		card(m, "proj", "visible", "Visible card");
		card(m, "proj", "ghosty", "Ghost card", { ghost: true });
		await page.goto(`${m.url}/p/proj/map`);
		const total = page.locator(".counts-strip [data-count=total]");
		// what, how and the visible card are the real cards
		await expect.soft(total, "the count leaves out the ghost").toHaveText("3");
		await page.getByRole("searchbox", { name: "Search" }).fill("card");
		await expect.soft(page.locator(".search-results [data-result=visible]"), "Visible card in the results").toBeVisible();
		await expect.soft(page.locator(".search-results [data-result=ghosty]"), "no Ghost card in the results").toHaveCount(0);
		expect.soft(await page.locator(".search-results").innerText(), "results do not name the ghost").not.toContain("Ghost card");
	} finally {
		m.cleanup();
	}
});
