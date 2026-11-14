import { expect, test } from "@playwright/test";
import { site } from "./fx-lib.ts";

test("the person accepts a ghost card with one click", async ({ page }) => {
	const w = await site();
	w.p.real("pipeline", ["--title", "Pipeline", "--why", "How data flows."]);
	w.p.add("use-a-queue", ["--parent", "pipeline", "--title", "Use a queue", "--why", "A queue decouples the stages."]);
	w.p.add("polling", ["--kind", "option", "--title", "Polling", "--why", "Poll the source."]);
	const link = w.p.werk("link", "polling", "use-a-queue", "--type", "alternative_to");
	expect(link.code, link.out).toBe(0);
	const s = await w.start();
	try {
		// The ghost card under the real card.
		await page.goto(s.page("pipeline"));
		const tile = page.locator('[data-tile="use-a-queue"]');
		await expect(tile).toContainText("Use a queue");
		await expect(tile.locator('[data-tag="proposed"]')).toBeVisible();

		await page.goto(s.page("use-a-queue"));
		const hero = page.locator("[data-hero]");
		await expect(hero).toContainText("Use a queue");
		// The look of a new card: ghost attribute and the proposed tag.
		await expect(hero).toHaveAttribute("data-ghost", "");
		await expect(hero.locator('[data-tag="proposed"]')).toBeVisible();
		await expect(hero.locator("[data-accept]")).toBeVisible();
		await expect(hero.locator("[data-accept]")).toHaveText("✓");
		await expect(hero.locator("[data-remove-open]")).toHaveCount(0);
		// The ghost option.
		const opt = page.locator('[data-tile="polling"]');
		await expect(opt).toBeVisible();
		await expect(opt).toContainText("Polling");
		await expect(opt.locator('[data-tag="proposed"]')).toBeVisible();

		await hero.locator("[data-accept]").click();

		const check = async () => {
			const h = page.locator("[data-hero]");
			await expect(h).not.toHaveAttribute("data-ghost", "");
			await expect(h.locator('[data-tag="proposed"]')).toHaveCount(0);
			await expect(h.locator("[data-accept]")).toHaveCount(0);
			await expect(h.locator("[data-remove-open]")).toBeVisible();
			await expect(h.locator("[data-remove-open]")).toHaveText("✕");
			const o = page.locator('[data-tile="polling"]');
			await expect(o).toBeVisible();
			await expect(o).not.toHaveAttribute("data-ghost", "");
			await expect(o.locator('[data-tag="proposed"]')).toHaveCount(0);
		};
		await check();
		await page.reload();
		await check();
		// The card is a real card under Pipeline.
		await page.goto(s.page("pipeline"));
		const t2 = page.locator('[data-tile="use-a-queue"]');
		await expect(t2).toBeVisible();
		await expect(t2.locator('[data-tag="proposed"]')).toHaveCount(0);
	} finally {
		await s.stop();
	}
});
