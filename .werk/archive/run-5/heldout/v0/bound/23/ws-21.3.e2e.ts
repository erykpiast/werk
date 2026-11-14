import { expect, test } from "@playwright/test";
import { site } from "./ws-lib.ts";

test("21.3 the person removes a card with children and keeps the children", async ({ page }) => {
	const s = await site([
		{ id: "root-topic", title: "Root topic" },
		{ id: "bad-parent", title: "Bad parent", parent: "root-topic" },
		{ id: "child-one", title: "Child one", parent: "bad-parent" },
		{ id: "child-two", title: "Child two", parent: "bad-parent" },
		{ id: "grandchild", title: "Grandchild", parent: "child-one" },
	]);
	try {
		await page.goto(s.mapUrl("bad-parent"));
		await page.locator("[data-hero] [data-remove-open]").click();
		const confirm = page.locator("[data-confirm]");
		await expect(confirm, "the confirmation shows inside the card").toBeVisible();
		await expect(page.locator("[data-hero] [data-confirm]").or(page.locator("[data-confirm]"))).toHaveCount(1);
		const buttons = confirm.getByRole("button");
		await expect(buttons).toHaveCount(3);
		expect.soft(await buttons.nth(0).innerText(), "the subtree answer names the count 4").toMatch(/\b4\b/);
		await expect.soft(confirm.getByRole("button", { name: /move its 2 children up to #root-topic/ })).toBeVisible();
		await expect.soft(confirm.getByRole("button", { name: /cancel/i })).toBeVisible();
		await confirm.getByRole("button", { name: /move its 2 children up/ }).click();
		await expect(page.locator("[data-confirm]")).toHaveCount(0);
		await page.goto(s.mapUrl("bad-parent"));
		await expect(page.locator('[data-view="missing"]'), "Bad parent left the map").toBeVisible();
		await page.goto(s.mapUrl("root-topic"));
		await expect(page.locator('[data-tile="child-one"]')).toBeVisible();
		await expect(page.locator('[data-tile="child-two"]')).toBeVisible();
		await expect(page.locator('[data-tile="bad-parent"]')).toHaveCount(0);
		await page.goto(s.mapUrl("child-one"));
		await expect(page.locator('[data-tile="grandchild"]')).toBeVisible();
	} finally {
		s.stop();
	}
});
