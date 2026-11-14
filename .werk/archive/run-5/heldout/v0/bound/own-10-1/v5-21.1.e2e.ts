import { expect, test } from "@playwright/test";
import { site } from "./v5-site.ts";

test("21.1 the person accepts a ghost card with one click", async ({
	page,
}) => {
	const s = await site(
		[
			{ id: "pipeline", title: "Pipeline", parent: "what" },
			{ id: "queue", title: "Use a queue", parent: "pipeline", ghost: true },
			{ id: "polling", title: "Polling", kind: "option", ghost: true },
		],
		(p) => p.must("link", "polling", "queue", "--type", "alternative_to"),
	);
	try {
		// the ghost card sits under the real card "Pipeline" as a tile, and the person opens it
		await page.goto(s.page("pipeline"));
		const tile = page.locator('[data-tile="queue"]');
		await expect(tile, "the ghost card shows under Pipeline").toBeVisible();
		await expect(tile, "the tile shows the look of a new card").toHaveAttribute(
			"data-ghost",
			"",
		);
		await tile.click();
		const hero = page.locator("[data-hero]");
		await expect(
			hero.getByRole("heading", { name: "Use a queue" }),
		).toBeVisible();
		await expect(
			hero,
			"the ghost card shows the look of a new card",
		).toHaveAttribute("data-ghost", "");
		await expect(
			hero.getByRole("button", { name: /accept/i }),
			"✓ shows",
		).toBeVisible();
		await expect(hero.locator("[data-accept]")).toHaveText("✓");
		await expect(
			hero.locator("[data-remove-open]"),
			"✕ does not show",
		).toHaveCount(0);
		await expect(hero.getByText("✕")).toHaveCount(0);
		// the ghost option shows as a ghost
		await expect(page.locator('[data-tile="polling"]')).toHaveAttribute(
			"data-ghost",
			"",
		);
		await hero.locator("[data-accept]").click();
		const real = async () => {
			await expect(hero, "the card is a real card").not.toHaveAttribute(
				"data-ghost",
				"",
			);
			await expect(
				hero.getByRole("heading", { name: "Use a queue" }),
			).toBeVisible();
			await expect(
				page.locator('[data-tile="polling"]'),
				"the option Polling is there",
			).toBeVisible();
			await expect(
				page.locator('[data-tile="polling"]'),
				"the option is a real option",
			).not.toHaveAttribute("data-ghost", "");
			await expect(hero.locator("[data-accept]"), "no ✓").toHaveCount(0);
			await expect(hero.locator("[data-remove-open]"), "✕ shows").toBeVisible();
		};
		await real();
		await page.reload();
		await real();
		await page.goto(s.page("pipeline"));
		await expect(page.locator('[data-tile="queue"]')).not.toHaveAttribute(
			"data-ghost",
			"",
		);
	} finally {
		s.stop();
	}
});
