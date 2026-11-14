import { expect, test } from "@playwright/test";
import { card, openCard, serve } from "./lib-g7.ts";

test("18.4 references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await serve();
	try {
		card(s.p, "map-log", "Map log card");
		card(s.p, "ui-render", "Ui render card");
		const body = [
			"## About #map-log",
			"",
			"```",
			"map-log",
			"```",
			"",
			"`ui-render` and `run ui-render now`",
			"",
			"https://example.com/page#map-log",
		].join("\n");
		card(s.p, "refs", "Refs card", body);
		await openCard(page, s.url, "Refs card");
		await expect(page.getByRole("heading", { name: "About #map-log" })).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("heading").locator("a")).toHaveCount(0);
		await expect(page.locator("pre a")).toHaveCount(0);
		await expect(page.locator("a", { hasText: "#ui-render" })).toHaveCount(1);
		await expect(page.locator("code", { hasText: "run ui-render now" })).toBeVisible();
		await expect(page.locator("a", { hasText: "run ui-render now" })).toHaveCount(0);
		await expect(page.locator("a", { hasText: "#map-log" })).toHaveCount(0);
		await expect(page.locator('a[href$="#map-log"]')).toHaveCount(1);
	} finally {
		s.stop();
	}
});
