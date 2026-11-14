import { expect, test } from "@playwright/test";
import { card, multi } from "./fz-lib.ts";

test("20.4 search finds a card by a word in its title and Escape clears the box", async ({ page }) => {
	const m = await multi(["shop"]);
	try {
		card(m, "shop", "seat", "We charge per seat");
		// more matches than the list may hold
		for (let i = 1; i <= 13; i++) card(m, "shop", `variant-${i}`, `Variant ${i} of the price per seat`);
		await page.goto(`${m.url}/p/shop/map`);
		const box = page.getByRole("searchbox", { name: "Search" });
		await box.fill("PER SEAT");
		const row = page.locator(".search-results [data-result=seat]");
		await expect(row).toBeVisible();
		await expect.soft(row.locator(".search-title")).toHaveText("We charge per seat");
		await expect.soft(row.locator(".search-id")).toHaveText("seat");
		const n = await page.locator(".search-results .search-row").count();
		expect.soft(n, `at most twelve rows, got ${n}`).toBeLessThanOrEqual(12);
		expect.soft(n, "the list is full").toBeGreaterThan(0);
		await box.press("Escape");
		await expect.soft(box, "the box is empty").toHaveValue("");
		await expect.soft(page.locator(".search-results"), "the list is closed").toHaveCount(0);
	} finally {
		m.cleanup();
	}
});
