import { expect, test } from "@playwright/test";
import { openCard, served } from "./bw-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const cards = [
		{ id: "map-ghost", title: "Ghost cards" },
		{ id: "reader", title: "Reader card", body: "see map-ghost.\n\nthe word what is plain English\n\nsee #what" },
	];
	const { p, s } = await served(cards);
	try {
		await openCard(page, p, s, cards[1] as { id: string; title: string });
		const ghost = page.locator("a", { has: page.locator("code", { hasText: /^#map-ghost$/ }) }).or(page.locator("a > code, code > a").filter({ hasText: /^#map-ghost$/ }));
		await expect(ghost.first()).toBeVisible({ timeout: 5000 });
		await expect(page.locator("body")).toContainText("#map-ghost.");
		await expect(page.locator("body")).toContainText("the word what is plain English");
		await expect(page.getByRole("link", { name: "what", exact: true })).toHaveCount(0);
		await expect(page.locator("code", { hasText: /^#what$/ }).first()).toBeVisible();
		await ghost.first().click();
		await expect(page.getByText("Ghost cards").first()).toBeVisible({ timeout: 5000 });
	} finally {
		await s.stop();
	}
});
