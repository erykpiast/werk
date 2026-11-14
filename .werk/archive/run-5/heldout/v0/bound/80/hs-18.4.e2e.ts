import { expect, test } from "@playwright/test";
import { site } from "./hs-lib18.ts";

const body = "## About #map-log\n\n```\nmap-log\n```\n\nSee `ui-render` and `run ui-render now` or https://example.com/page#map-log";

test("references inside headings, fences and URLs never link", async ({ page }) => {
	test.setTimeout(30000);
	const s = await site([{ id: "map-log" }, { id: "ui-render" }, { id: "host", body }]);
	try {
		await page.goto(s.cardUrl("host"));
		await expect(page.getByRole("heading", { name: "About #map-log" }), "the card page shows the heading").toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("heading").getByRole("link")).toHaveCount(0);
		await expect(page.locator("pre").getByRole("link")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toHaveCount(1);
		await expect(page.locator("code", { hasText: "run ui-render now" }).getByRole("link")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#map-log" })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
