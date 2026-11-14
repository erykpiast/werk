import { expect, test } from "@playwright/test";
import { openCard, serveProjects } from "./bb-F-e2e-lib.ts";

test("18.4 references inside headings, fences and URLs never link", async ({ page }) => {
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
	const h = await serveProjects([
		{ name: "alpha", cards: [{ id: "map-log", title: "Map log" }, { id: "ui-render", title: "UI render" }, { id: "host", title: "Host card", body }] },
	]);
	try {
		await openCard(page, h.base("alpha"), "Host card");
		const heading = page.getByRole("heading", { name: /About/ });
		await expect(heading).toBeVisible({ timeout: 5000 });
		await expect(heading).toContainText("#map-log");
		expect(await heading.locator("a").count()).toBe(0);
		const fence = page.locator("pre");
		await expect(fence).toContainText("map-log");
		expect(await fence.locator("a").count()).toBe(0);
		await expect(page.locator("a code", { hasText: /^#ui-render$/ })).toBeVisible();
		const cmd = page.locator("code", { hasText: "run ui-render now" });
		await expect(cmd).toBeVisible();
		expect(await cmd.evaluate((e) => !!e.closest("a"))).toBe(false);
		const url = page.getByRole("link", { name: /example\.com\/page/ });
		await expect(url).toHaveAttribute("href", "https://example.com/page#map-log");
		expect(await url.locator("a, code").count()).toBe(0);
		expect(await page.locator("a", { hasText: /^#?map-log$/ }).count()).toBe(0);
	} finally {
		h.s.stop();
	}
});
