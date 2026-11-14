import { expect, test } from "@playwright/test";
import { site } from "./fin-lib18.ts";

test("18.4 references inside headings, fences and URLs never link", async ({ page }) => {
	const body = "## About #map-log\n\n```\nmap-log\n```\n\nonly `ui-render` here and `run ui-render now` there and https://example.com/page#map-log end\n";
	const s = await site([{ id: "map-log" }, { id: "ui-render" }, { id: "host", body }]);
	try {
		await page.goto(s.cardUrl("host"));
		await expect.soft(page.getByRole("heading", { name: /About #map-log/ }), "heading shows #map-log").toBeVisible({ timeout: 3000 });
		await expect.soft(page.getByRole("heading").getByRole("link"), "no link in the heading").toHaveCount(0);
		await expect.soft(page.locator("pre").getByRole("link"), "no link in the fence").toHaveCount(0);
		await expect.soft(page.getByRole("link", { name: "#ui-render", exact: true }), "ui-render span is a link").toHaveCount(1, { timeout: 1000 });
		await expect.soft(page.locator("code", { hasText: "run ui-render now" }), "command span is code").toHaveCount(1);
		await expect.soft(page.getByRole("link").filter({ hasText: "ui-render now" }), "command span has no link").toHaveCount(0);
		const urlLinks = await page.getByRole("link").evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).textContent + "|" + e.getAttribute("href")));
		expect.soft(urlLinks.filter((t) => /map-log/.test(t) && !/^https:\/\/example\.com\/page#map-log\|/.test(t)), "no link on the #map-log fragment").toEqual([]);
	} finally {
		s.stop();
	}
});
