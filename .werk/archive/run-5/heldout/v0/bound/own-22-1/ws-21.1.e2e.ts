import { expect, test } from "@playwright/test";
import { site } from "./ws-lib.ts";

test("21.1 the person accepts a ghost card with one click", async ({ page }) => {
	const s = await site([
		{ id: "pipeline", title: "Pipeline" },
		{ id: "queue", title: "Use a queue", parent: "pipeline", ghost: true },
		{ id: "polling", title: "Polling", kind: "option", ghost: true },
	]);
	try {
		const l = s.werk("link", "polling", "queue", "--type", "alternative_to", "--why", "Another way to take the work.");
		expect(l.code, l.out).toBe(0);
		await page.goto(s.mapUrl("queue"));
		const hero = page.locator("[data-hero]");
		await expect(hero.getByRole("heading", { name: "Use a queue" })).toBeVisible();
		// the look of a new card
		await expect(hero, "the ghost shows the look of a new card").toHaveAttribute("data-ghost", "");
		await expect(hero.locator("[data-accept]"), "the ghost shows ✓").toBeVisible();
		await expect(hero.locator("[data-accept]")).toHaveText("✓");
		await expect(hero.locator("[data-remove-open]"), "the ghost shows no ✕").toHaveCount(0);
		const optionTile = page.locator('[data-tile="polling"]');
		await expect(optionTile).toBeVisible();
		await expect(optionTile, "the option is a ghost").toHaveAttribute("data-ghost", "");
		// under Pipeline the card is a ghost tile
		await page.goto(s.mapUrl("pipeline"));
		await expect(page.locator('[data-tile="queue"]')).toHaveAttribute("data-ghost", "");
		await page.goto(s.mapUrl("queue"));
		await page.locator("[data-hero] [data-accept]").click();
		const after = async () => {
			await expect(page.locator("[data-hero]")).not.toHaveAttribute("data-ghost", "");
			await expect(page.locator("[data-hero] [data-accept]"), "no ✓ after").toHaveCount(0);
			await expect(page.locator("[data-hero] [data-remove-open]"), "✕ after").toBeVisible();
			await expect(page.locator("[data-hero] [data-remove-open]")).toHaveText("✕");
			await expect(page.locator('[data-tile="polling"]'), "the option is real").not.toHaveAttribute("data-ghost", "");
			await expect(page.locator('[data-tile="polling"] [data-tag="proposed"]')).toHaveCount(0);
		};
		await after();
		await page.reload();
		await after();
		await page.goto(s.mapUrl("pipeline"));
		await expect(page.locator('[data-tile="queue"]')).not.toHaveAttribute("data-ghost", "");
	} finally {
		s.stop();
	}
});
