import { expect, test } from "@playwright/test";
import { openMap } from "./y-lib18.ts";

// a card reference links and leaves trailing punctuation as text
test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const { proc, url } = await openMap([{ id: "body-card", title: "Card", body: "see map-ghost. the word what is plain English. see #what" }]);
	try {
		await page.goto(url);
		await expect(page.locator("a code", { hasText: "#map-ghost" })).toBeVisible();
		await expect(page.locator("a code", { hasText: "#what" })).toBeVisible();
		await page.locator("a", { hasText: "#map-ghost" }).click();
		await expect(page).toHaveURL(/map-ghost/);
	} finally {
		proc.kill();
	}
});
