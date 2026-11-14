import { expect, test } from "@playwright/test";
import { site } from "./ws-lib.ts";

// A card with no parent is a top card of the map; the only one the person can remove is "how", so "Top branch" is "how" here.
test("21.4 removal offers the right answers for a card with no children and for a card with no parent", async ({ page }) => {
	const s = await site([
		{ id: "leaf-card", title: "Leaf card" },
		{ id: "branch-child", title: "Branch child", parent: "how" },
	]);
	try {
		await page.goto(s.mapUrl("leaf-card"));
		await page.locator("[data-hero] [data-remove-open]").click();
		const confirm = page.locator("[data-confirm]");
		await expect(confirm).toBeVisible();
		await expect(confirm.getByRole("button")).toHaveCount(2);
		await expect(confirm).toContainText(/remove this card\?/i);
		await confirm.getByRole("button", { name: "Remove", exact: true }).click();
		await page.goto(s.mapUrl("leaf-card"));
		await expect(page.locator('[data-view="missing"]')).toBeVisible();

		await page.goto(s.mapUrl("how"));
		await page.locator("[data-hero] [data-remove-open]").click();
		const top = page.locator("[data-confirm]");
		await expect(top).toBeVisible();
		await expect(top.getByRole("button", { name: /remove it and its \d+ sub-card/i }), "the subtree answer with a count").toBeVisible();
		await expect(top.getByRole("button", { name: /cancel/i })).toBeVisible();
		await expect(top.getByRole("button", { name: /move its/i }), "no move-up answer").toHaveCount(0);
		await top.getByRole("button", { name: /cancel/i }).click();
		await expect(page.locator("[data-confirm]")).toBeHidden();
		await page.goto(s.mapUrl("how"));
		await expect(page.locator('[data-view="missing"]')).toHaveCount(0);
		await expect(page.locator('[data-tile="branch-child"]')).toBeVisible();
	} finally {
		s.stop();
	}
});
