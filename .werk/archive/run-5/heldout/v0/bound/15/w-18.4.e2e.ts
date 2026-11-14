import { expect, test } from "@playwright/test";
import { serveMap } from "./w-lib18.ts";

const body = "## About #map-log\n\n```\nmap-log\n```\n\nSee `ui-render` and `run ui-render now` and https://example.com/page#map-log here.";

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const m = await serveMap([["map-log", "Log."], ["ui-render", "Render."], ["note", body]]);
	try {
		await m.open(page, "note");
		await expect(page.locator("h2 a")).toHaveCount(0);
		await expect(page.locator("h2")).toContainText("#map-log");
		await expect(page.locator("pre a")).toHaveCount(0);
		await expect(page.locator("a code, code a").filter({ hasText: "#ui-render" })).toBeVisible();
		await expect(page.locator("code", { hasText: "run ui-render now" })).toBeVisible();
		await expect(page.locator("a", { hasText: "run ui-render now" })).toHaveCount(0);
		await expect(page.locator("p a", { hasText: "map-log" })).toHaveCount(0);
	} finally { m.stop(); }
});
