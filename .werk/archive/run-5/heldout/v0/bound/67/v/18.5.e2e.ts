import { expect, test } from "@playwright/test";
import { card, openCard, serve, werk } from "./lib-g7.ts";

test("18.5 a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const s = await serve();
	try {
		card(s.p, "legacy-importer", "Legacy importer");
		card(s.p, "new-idea", "New idea", "", { ghost: true });
		card(s.p, "mentions", "Mentions card", "`#legacy-importer` and `#new-idea`");
		await openCard(page, s.url, "Mentions card");
		await expect(page.locator("a", { hasText: "#legacy-importer" })).toHaveCount(1, { timeout: 5000 });
		await expect(page.locator("a", { hasText: "#new-idea" })).toHaveCount(1);
		expect(werk(s.p, ["remove", "legacy-importer", "--actor", "you"]).code).toBe(0);
		expect(werk(s.p, ["discard", "new-idea"]).code).toBe(0);
		await expect(page.locator("a", { hasText: "#legacy-importer" })).toHaveCount(0, { timeout: 5000 });
		await expect(page.locator("a", { hasText: "#new-idea" })).toHaveCount(0);
		await expect(page.getByText("#legacy-importer")).toBeVisible();
		await expect(page.getByText("#new-idea")).toBeVisible();
		expect(werk(s.p, ["restore", "legacy-importer"]).code).toBe(0);
		await expect(page.locator("a", { hasText: "#legacy-importer" })).toHaveCount(1, { timeout: 5000 });
		await expect(page.locator("a", { hasText: "#new-idea" })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
