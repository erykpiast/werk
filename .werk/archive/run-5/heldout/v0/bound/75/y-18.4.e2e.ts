import { expect, test } from "@playwright/test";
import { serveMap } from "./y-lib18.ts";

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await serveMap([{ id: "map-log", title: "Log card" }, { id: "ui-render", title: "Render card" }, { id: "c1", title: "Mix card", body: "## About #map-log\n\n```\nmap-log\n```\n\n`ui-render` and `run ui-render now` and https://example.com/page#map-log" }]);
	try {
		await page.goto(s.url);
		// Open the card in the map: the person reaches the card page by the card's title.
		await page.getByText("Mix card").first().click({ timeout: 5000 });
		await expect(page.getByRole("link", { name: "#ui-render" })).toBeVisible();
		await expect(page.getByRole("link", { name: "#map-log" })).toHaveCount(0);
	} finally { s.stop(); }
});
