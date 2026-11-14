import { expect, test } from "@playwright/test";
import { boot } from "./p3-lib.ts";

test("the person removes a card with children and keeps the children", async ({
	page,
}) => {
	const s = await boot({
		setup: ({ werk }) => {
			const card = (id: string, title: string, parent: string) => {
				werk(
					"add",
					id,
					"--title",
					title,
					"--why",
					`Why ${id}.`,
					"--parent",
					parent,
					"--who",
					"me",
				);
				werk("accept", id, "--actor", "you");
			};
			card("root-topic", "Root topic", "what");
			card("bad-parent", "Bad parent", "root-topic");
			card("child-one", "Child one", "bad-parent");
			card("child-two", "Child two", "bad-parent");
			card("grandchild", "Grandchild", "child-one");
		},
	});
	try {
		await page.goto(`${s.url}/p/${s.name}/map/bad-parent`);
		const hero = page.locator("[data-hero]");
		await hero.locator("[data-remove-open]").click();
		const confirm = hero.locator("[data-confirm]");
		await expect(confirm).toBeVisible();
		const buttons = confirm.getByRole("button");
		await expect(buttons).toHaveCount(3);
		// The subtree answer carries the count 4: the card and the three cards below it.
		const subtree = confirm.locator("[data-remove-go]:not([data-reparent])");
		await expect
			.soft(subtree, "the subtree answer shows the count 4")
			.toContainText(/\b4\b/);
		const keep = confirm.locator("[data-reparent]");
		await expect(keep).toContainText(/2 children up to #root-topic/);
		await expect(confirm.locator("[data-remove-cancel]")).toBeVisible();

		await keep.click();

		await expect(page.locator('[data-view="missing"]')).toBeVisible();
		await page.goto(`${s.url}/p/${s.name}/map/root-topic`);
		await expect(page.locator('[data-tile="bad-parent"]')).toHaveCount(0);
		await expect(page.locator('[data-tile="child-one"]')).toBeVisible();
		await expect(page.locator('[data-tile="child-two"]')).toBeVisible();
		await page.goto(`${s.url}/p/${s.name}/map/child-one`);
		await expect(page.locator('[data-tile="grandchild"]')).toBeVisible();
	} finally {
		await s.stop();
		s.remove();
	}
});
