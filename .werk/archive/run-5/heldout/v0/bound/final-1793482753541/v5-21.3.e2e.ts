import { expect, test } from "@playwright/test";
import { site } from "./v5-site.ts";

test("21.3 the person removes a card with children and keeps the children", async ({
	page,
}) => {
	const s = await site([
		{ id: "root-topic", title: "Root topic", parent: "what" },
		{ id: "bad-parent", title: "Bad parent", parent: "root-topic" },
		{ id: "child-one", title: "Child one", parent: "bad-parent" },
		{ id: "child-two", title: "Child two", parent: "bad-parent" },
		{ id: "grandchild", title: "Grandchild", parent: "child-one" },
	]);
	try {
		await page.goto(s.page("bad-parent"));
		const hero = page.locator("[data-hero]");
		await hero.locator("[data-remove-open]").click();
		const confirm = hero.locator("[data-confirm]");
		await expect(confirm, "a confirmation shows inside the card").toBeVisible();
		const buttons = confirm.getByRole("button");
		await expect(buttons, "three answers").toHaveCount(3);
		const texts = await buttons.allInnerTexts();
		// answer one: remove the card and its subtree, with the count 4 (the card, two children and one grandchild)
		expect(
			texts[0],
			`the subtree answer names the count 4: ${texts[0]}`,
		).toMatch(/\b4\b/);
		expect(
			texts[1],
			`the keep answer names 2 children and the parent: ${texts[1]}`,
		).toMatch(/2 children up to #root-topic/);
		expect(texts[2]).toMatch(/cancel/i);
		await confirm
			.getByRole("button", { name: /move its 2 children up/ })
			.click();
		await expect(
			page.locator('[data-view="missing"]'),
			"Bad parent leaves the map",
		).toBeVisible();
		await page.goto(s.page("root-topic"));
		await expect(page.locator('[data-tile="bad-parent"]')).toHaveCount(0);
		await expect(
			page.locator('[data-tile="child-one"]'),
			"Child one is under Root topic",
		).toBeVisible();
		await expect(
			page.locator('[data-tile="child-two"]'),
			"Child two is under Root topic",
		).toBeVisible();
		await expect(page.locator('[data-tile="grandchild"]')).toHaveCount(0);
		await page.goto(s.page("child-one"));
		await expect(
			page.locator('[data-tile="grandchild"]'),
			"Grandchild is still under Child one",
		).toBeVisible();
	} finally {
		s.stop();
	}
});
