import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./w-lib18.ts";

const body = ["## About #map-log", "", "```", "map-log", "```", "", "`ui-render`", "", "`run ui-render now`", "", "https://example.com/page#map-log"].join("\n");

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await serveMap([
		{ id: "map-log", title: "Log card" },
		{ id: "ui-render", title: "Render card" },
		{ id: "c1", title: "Mixed card", body },
	]);
	try {
		await openCard(page, s.url, "Mixed card");
		await expect(page.getByRole("heading", { name: "About #map-log" })).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("heading", { name: "About #map-log" }).getByRole("link")).toHaveCount(0);
		await expect(page.locator("pre").getByRole("link")).toHaveCount(0);
		const only = page.getByRole("link", { name: "#ui-render" });
		await expect(only).toBeVisible();
		expect(await only.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono/i);
		await expect(page.locator("code", { hasText: "run ui-render now" }).getByRole("link")).toHaveCount(0);
		const address = page.getByRole("link", { name: /example\.com\/page/ });
		await expect(address.filter({ hasText: "#map-log" })).toHaveCount(1);
		await expect(page.getByRole("link", { name: "#map-log", exact: true })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
