import { expect, test } from "@playwright/test";
import { card, openCard, serve } from "./lib-g7.ts";

test("18.3 a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await serve();
	try {
		card(s.p, "map-ghost", "Ghost map card", "target body");
		card(s.p, "refs", "Refs card", "see map-ghost. the word what is plain English. see #what");
		await openCard(page, s.url, "Refs card");
		const link = page.locator("a", { hasText: "#map-ghost" });
		await expect(link).toHaveCount(1, { timeout: 5000 });
		expect(await link.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono/i);
		await expect(link).toHaveText("#map-ghost");
		await expect(page.getByText("see #map-ghost.")).toBeVisible();
		await expect(page.locator("a", { hasText: /^what$/ })).toHaveCount(0);
		await expect(page.locator("a", { hasText: "#what" })).toHaveCount(1);
		await link.click();
		await expect(page.getByText("target body")).toBeVisible({ timeout: 5000 });
	} finally {
		s.stop();
	}
});
