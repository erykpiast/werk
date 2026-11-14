import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./w-lib18.ts";

const body = [
	"## About #map-log",
	"",
	"```",
	"map-log",
	"```",
	"",
	"`ui-render`",
	"",
	"`run ui-render now`",
	"",
	"https://example.com/page#map-log",
].join("\n");

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await serveMap([
		{ id: "map-log", title: "Log card" },
		{ id: "ui-render", title: "Render card" },
		{ id: "c1", title: "Plain card", body },
	]);
	try {
		await openCard(page, s.url, "Plain card");
		await expect(page.getByRole("heading", { name: "About #map-log" })).toBeVisible({ timeout: 3000 });
		await expect(page.getByRole("heading").getByRole("link")).toHaveCount(0);
		await expect(page.locator("pre a")).toHaveCount(0);
		const uiLink = page.getByRole("link", { name: "#ui-render", exact: true });
		await expect(uiLink).toHaveCount(1);
		expect(await uiLink.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono|courier|consolas/i);
		await expect(page.locator("code", { hasText: "run ui-render now" })).toBeVisible();
		await expect(page.locator("code", { hasText: "run ui-render now" }).locator("a")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#map-log" })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
