// 18.3: a card reference links and leaves trailing punctuation as text.
import { expect, test } from "@playwright/test";
import { site } from "./hf-site.ts";

test("18.3 references", async ({ page }) => {
	const s = await site([
		{ id: "map-ghost" },
		{ id: "what" },
		{ id: "host", body: "see map-ghost. The word what is plain English. And see #what" },
	]);
	try {
		await page.goto(s.cardUrl("host"));
		const link = page.getByRole("link", { name: "#map-ghost", exact: true });
		await expect(link).toBeVisible({ timeout: 5000 });
		expect(await link.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/mono/i);
		await expect(page.locator("p, div").filter({ hasText: "see #map-ghost." }).first()).toBeVisible();
		await expect(page.getByRole("link", { name: "what", exact: true })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#what", exact: true })).toBeVisible();
		await link.click();
		await expect(page).toHaveURL(/map-ghost/);
	} finally {
		s.stop();
	}
});
