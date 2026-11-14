import { expect, test } from "@playwright/test";
import { site } from "./fx-lib.ts";

test("the person removes a card with children and keeps the children", async ({ page }) => {
	const w = await site();
	const p = w.p;
	p.real("root-topic", ["--title", "Root topic"]);
	p.real("bad-parent", ["--title", "Bad parent", "--parent", "root-topic"]);
	p.real("child-one", ["--title", "Child one", "--parent", "bad-parent"]);
	p.real("child-two", ["--title", "Child two", "--parent", "bad-parent"]);
	p.real("grandchild", ["--title", "Grandchild", "--parent", "child-one"]);
	const s = await w.start();
	try {
		await page.goto(s.page("bad-parent"));
		const hero = page.locator("[data-hero]");
		await hero.locator("[data-remove-open]").click();
		const confirm = page.locator("[data-confirm]");
		await expect(confirm).toBeVisible();
		// The confirmation sits inside the card.
		await expect(hero.locator("[data-confirm]")).toBeVisible();
		const buttons = confirm.getByRole("button");
		await expect(buttons).toHaveCount(3);
		const texts = await buttons.allInnerTexts();
		console.log(JSON.stringify(texts));
		// Remove the card and its subtree, with the count 4.
		expect.soft(texts.some((t) => /subtree|sub-card|card/i.test(t) && /\b4\b/.test(t)), `the subtree answer names the count 4: ${JSON.stringify(texts)}`).toBe(true);
		// Remove only the card and move its 2 children up to Root topic.
		expect(texts.some((t) => /only/i.test(t) && /\b2\b/.test(t) && /(Root topic|root-topic)/.test(t)), `the keep answer names 2 children and the parent: ${JSON.stringify(texts)}`).toBe(true);
		expect(texts.some((t) => /cancel/i.test(t))).toBe(true);

		await confirm.locator("[data-reparent]").click();

		await page.goto(s.page("root-topic"));
		await expect(page.locator('[data-tile="bad-parent"]')).toHaveCount(0);
		await expect(page.locator('[data-tile="child-one"]')).toBeVisible();
		await expect(page.locator('[data-tile="child-two"]')).toBeVisible();
		await page.goto(s.page("bad-parent"));
		await expect(page.locator('[data-view="missing"]')).toBeVisible();
		await page.goto(s.page("child-one"));
		await expect(page.locator('[data-tile="grandchild"]')).toBeVisible();
		await expect(page.locator('[data-links="Refines"]')).toContainText("#root-topic");
	} finally {
		await s.stop();
	}
});
