import { expect, test } from "@playwright/test";
import { card, multi } from "./fz-lib.ts";

test("20.3 a hash search lists the exact id first and then ids that start with it", async ({ page }) => {
	const m = await multi(["shop"]);
	try {
		// the card with the inner match is first in map order, so only the ranking can put it last
		card(m, "shop", "vi-map-g-notes", "Notes on the map graph");
		card(m, "shop", "map-graph", "Map graph view");
		card(m, "shop", "map-g", "Map group");
		await page.goto(`${m.url}/p/shop/map`);
		const box = page.getByRole("searchbox", { name: "Search" });
		await box.fill("#map-g");
		const rows = page.locator(".search-results .search-row");
		await expect(rows).toHaveCount(3);
		const ids = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-result")));
		expect.soft(ids, "exact id, prefix id, then inner match").toEqual(["map-g", "map-graph", "vi-map-g-notes"]);
		for (let i = 0; i < 3; i++) {
			await expect.soft(rows.nth(i).locator(".dot[data-dot]"), `row ${i} has a status dot`).toHaveCount(1);
			await expect.soft(rows.nth(i).locator(".search-title"), `row ${i} has a title`).not.toHaveText("");
			await expect.soft(rows.nth(i).locator(".search-id"), `row ${i} has an id label`).toHaveText(ids[i] ?? "?");
		}
		await expect(rows.nth(0)).toHaveAttribute("data-selected", "");
		await box.press("ArrowDown");
		await expect(rows.nth(1)).toHaveAttribute("data-selected", "");
		await box.press("ArrowUp");
		await expect.soft(rows.nth(0), "the selection returns to the first row").toHaveAttribute("data-selected", "");
		await box.press("Enter");
		await expect.soft(page).toHaveURL(/\/p\/shop\/map\/map-g$/);
		await expect.soft(page.locator("[data-crumb-current]")).toHaveText("Map group");
	} finally {
		m.cleanup();
	}
});
