import { expect, test } from "@playwright/test";
import { site } from "./hs-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	test.setTimeout(30000);
	const s = await site([
		{ id: "map-ghost", title: "The ghost card" },
		{ id: "host", body: "see map-ghost. The word what is plain English. And see #what" },
	]);
	try {
		await page.goto(s.cardUrl("host"));
		const ghost = page.getByRole("link", { name: "#map-ghost", exact: true });
		await expect(ghost, "the card page shows #map-ghost as a link").toBeVisible({ timeout: 5000 });
		expect(await ghost.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/mono|courier|consolas/i);
		await expect(page.getByText("see #map-ghost.", { exact: false })).toBeVisible();
		await expect(page.getByRole("link", { name: "what", exact: true })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#what", exact: true })).toBeVisible();
		await ghost.click();
		await expect(page).toHaveURL(/map-ghost/);
	} finally {
		s.stop();
	}
});
