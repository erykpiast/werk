import { expect, test } from "@playwright/test";
import { site } from "./lib-F18.ts";

const body = "## About #map-log\n\n```\nmap-log\n```\n\nspan `ui-render` and `run ui-render now` and https://example.com/page#map-log";

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const t = await site([{ id: "map-log" }, { id: "ui-render" }, { id: "host", title: "Host", body }]);
	try {
		await page.goto(t.url("host"));
		const h = page.getByRole("heading", { name: /About #map-log/ });
		await expect(h).toBeVisible();
		await expect(h.getByRole("link")).toHaveCount(0);
		await expect(page.locator("pre").getByRole("link")).toHaveCount(0);
		await expect(page.locator("pre")).toContainText("map-log");
		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toHaveCount(1);
		const cmd = page.getByText("run ui-render now");
		await expect(cmd).toBeVisible();
		await expect(cmd.locator("xpath=ancestor-or-self::a")).toHaveCount(0);
		await expect(cmd.locator("a")).toHaveCount(0);
		await expect(page.getByRole("link", { name: /example\.com\/page#map-log/ })).toHaveCount(1);
		await expect(page.getByRole("link", { name: "#map-log", exact: true })).toHaveCount(0);
	} finally {
		await t.s.stop();
	}
});
