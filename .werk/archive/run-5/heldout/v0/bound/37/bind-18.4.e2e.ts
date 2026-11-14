import { expect, test } from "@playwright/test";
import { site } from "./bind-lib18.ts";

const body = "## About #map-log\n\n```\nmap-log\n```\n\n`ui-render` and `run ui-render now` and https://example.com/page#map-log";

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await site([{ id: "map-log" }, { id: "ui-render" }, { id: "host", body }]);
	try {
		await page.goto(s.cardUrl("host"));
		const heading = page.getByRole("heading", { name: "About #map-log" });
		await expect(heading).toBeVisible();
		await expect(heading.getByRole("link")).toHaveCount(0);
		const fence = page.locator("pre");
		await expect(fence).toHaveText("map-log");
		await expect(fence.getByRole("link")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toBeVisible();
		const command = page.locator("code", { hasText: "run ui-render now" });
		await expect(command).toBeVisible();
		await expect(command.getByRole("link")).toHaveCount(0);
		const address = page.getByText("https://example.com/page#map-log");
		await expect(address).toBeVisible();
		await expect(address.getByRole("link", { name: "#map-log" })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
