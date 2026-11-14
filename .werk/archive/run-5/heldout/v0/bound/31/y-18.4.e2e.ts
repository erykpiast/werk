import { expect, test } from "@playwright/test";
import { openMap } from "./y-lib18.ts";

// references inside headings, fences and URLs never link
test("references inside headings, fences and URLs never link", async ({ page }) => {
	const { proc, url } = await openMap([{ id: "body-card", title: "Card", body: "## About #map-log\n\n```\nmap-log\n```\n\n`ui-render` and `run ui-render now` at https://example.com/page#map-log" }]);
	try {
		await page.goto(url);
		await expect(page.locator("a", { hasText: "#ui-render" })).toHaveCount(1);
		await expect(page.locator("a", { hasText: "map-log" })).toHaveCount(0);
	} finally {
		proc.kill();
	}
});
