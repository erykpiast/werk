import { expect, test } from "@playwright/test";
import { addCards, decide, need, site } from "./gk-lib.ts";

test("19.5 an option's page shows the card it is an alternative to", async ({ page }) => {
	const s = await site(["proj"], ({ proj }) => {
		const p = proj!;
		addCards(p, [
			{ id: "per-seat", title: "We charge per seat", extra: ["--who", "me"] },
			{ id: "per-usage", title: "We charge per usage", kind: "option", extra: ["--why_not", "Usage is hard to predict for buyers"] },
		]);
		need(p.werk("link", "per-usage", "per-seat", "--type", "alternative_to").code === 0, "link option");
		decide(p, "per-seat");
	});
	try {
		await page.goto(s.cardUrl("proj", "per-seat"));
		const options = page.locator("section.options");
		await expect.soft(options.locator("h2"), "an Options section").toContainText("Options");
		const tile = options.locator('[data-tile="per-usage"]');
		await expect(tile, "a tile for the option").toBeVisible();
		await expect.soft(tile, "the title on the tile").toContainText("We charge per usage");
		await tile.click();
		const hero = page.locator("[data-hero]");
		await expect(hero.locator(".hero-title"), "the option page opens").toHaveText("We charge per usage");
		await expect.soft(hero.locator('[data-tag="kind"]'), "the kind option").toHaveText("option");
		await expect.soft(hero, "the reason it lost").toContainText("Usage is hard to predict for buyers");
		const alt = page.locator('[data-links="Alternative to"]');
		await expect.soft(alt.locator('li[data-row="per-seat"]'), "the Alternative to row").toContainText("#per-seat");
		await expect.soft(alt.locator('li[data-row="per-seat"]'), "the title in the row").toContainText("We charge per seat");
		await expect.soft(page.locator('article[data-view="card"] nav[aria-label="Breadcrumb"]'), "the same layout as a card page").toBeVisible();
	} finally {
		s.stop();
	}
});
