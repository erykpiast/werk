import { expect, test } from "@playwright/test";
import { site } from "./fx-lib.ts";

// A real card with no parent is a top card; the map allows only `what` and `how`, and `what` has no ✕.
// So "Top branch" is the top card `how`, whose title is fixed by `werk init`.
test("removal offers the right answers for a card with no children and for a card with no parent", async ({ page }) => {
	const w = await site();
	const p = w.p;
	p.real("leaf-card", ["--title", "Leaf card"]);
	p.real("branch-child", ["--title", "Branch child", "--parent", "how"]);
	const s = await w.start();
	try {
		await page.goto(s.page("leaf-card"));
		const hero = page.locator("[data-hero]");
		await hero.locator("[data-remove-open]").click();
		const confirm = hero.locator("[data-confirm]");
		await expect(confirm).toBeVisible();
		await expect(confirm).toContainText("?");
		const answers = await confirm.getByRole("button").allInnerTexts();
		expect(answers.map((a) => a.toLowerCase()), JSON.stringify(answers)).toEqual(["remove", "cancel"]);
		await confirm.getByRole("button", { name: "Remove", exact: true }).click();
		await page.goto(s.page("leaf-card"));
		await expect(page.locator('[data-view="missing"]')).toBeVisible();

		await page.goto(s.page("how"));
		const top = page.locator("[data-hero]");
		await top.locator("[data-remove-open]").click();
		const c2 = top.locator("[data-confirm]");
		await expect(c2).toBeVisible();
		const texts = await c2.getByRole("button").allInnerTexts();
		expect(texts.some((t) => /\d/.test(t) && /(subtree|sub-card)/i.test(t)), `an answer removes the card and its subtree with a count: ${JSON.stringify(texts)}`).toBe(true);
		expect(texts.some((t) => /cancel/i.test(t))).toBe(true);
		expect(texts.some((t) => /\bmove\b|children up/i.test(t)), `no answer moves the children up: ${JSON.stringify(texts)}`).toBe(false);
		await c2.getByRole("button", { name: /cancel/i }).click();
		await expect(c2).toBeHidden();
		await page.goto(s.page("how"));
		await expect(page.locator("[data-hero]")).toBeVisible();
		await expect(page.locator('[data-tile="branch-child"]')).toBeVisible();
	} finally {
		await s.stop();
	}
});
