// 18.4: references inside headings, fences, commands and URLs never link.
import { expect, test } from "@playwright/test";
import { site } from "./hf-site.ts";

const body = "## About #map-log\n\n```\nmap-log\n```\n\nSee `ui-render` and `run ui-render now` and https://example.com/page#map-log";

test("18.4 no link", async ({ page }) => {
	const s = await site([{ id: "map-log" }, { id: "ui-render" }, { id: "host", body }]);
	try {
		await page.goto(s.cardUrl("host"));
		await expect(page.getByRole("heading", { name: "About #map-log" })).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("heading").locator("a")).toHaveCount(0);
		await expect(page.locator("pre a")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toBeVisible();
		await expect(page.locator("code", { hasText: "run ui-render now" }).locator("a")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#map-log" })).toHaveCount(0);
		await expect(page.getByText("https://example.com/page#map-log")).toBeVisible();
	} finally {
		s.stop();
	}
});
