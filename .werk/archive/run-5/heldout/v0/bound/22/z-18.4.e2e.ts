import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./z-lib18.ts";

const body = ["## About #map-log", "", "```", "map-log", "```", "", "`ui-render`", "", "`run ui-render now`", "", "https://example.com/page#map-log"].join("\n");

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await serveMap([
		{ id: "map-log", title: "Log card" },
		{ id: "ui-render", title: "Render card" },
		{ id: "c1", title: "Mixed card", body },
	]);
	try {
		await openCard(page, s.url, "Mixed card");
		await expect(page.getByRole("heading", { name: "About #map-log" })).toBeVisible();
		await expect(page.getByRole("heading").getByRole("link")).toHaveCount(0);
		await expect(page.locator("pre").getByRole("link")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#ui-render" })).toBeVisible();
		await expect(page.locator("code", { hasText: "run ui-render now" }).getByRole("link")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#map-log" })).toHaveCount(0);
	} finally { s.stop(); }
});
