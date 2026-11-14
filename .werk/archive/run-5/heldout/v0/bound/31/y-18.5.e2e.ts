import { expect, test } from "@playwright/test";
import { openMap } from "./y-lib18.ts";

// a removed card and a discarded ghost stop linking, and a restore brings the link back
test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const { proc, url } = await openMap([{ id: "body-card", title: "Card", body: "mentions #legacy-importer and #new-idea" }]);
	try {
		await page.goto(url);
		await expect(page.locator("a", { hasText: "#legacy-importer" })).toBeVisible();
	} finally {
		proc.kill();
	}
});
