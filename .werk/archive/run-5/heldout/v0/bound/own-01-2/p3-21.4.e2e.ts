import { expect, test } from "@playwright/test";
import { boot } from "./p3-lib.ts";

// A card with no parent is a root card in this product: only "what" and "how" have none, and "what" has no ✕.
// So "Top branch" is the root "how", given that title by an accepted change.
test("removal offers the right answers for a card with no children and for a card with no parent", async ({
	page,
}) => {
	const s = await boot({
		setup: ({ werk }) => {
			werk(
				"add",
				"leaf",
				"--title",
				"Leaf card",
				"--why",
				"A leaf.",
				"--who",
				"me",
			);
			werk("accept", "leaf", "--actor", "you");
			werk("kill", "how", "--form", "revisit");
			werk(
				"propose",
				"how",
				"--title",
				"Top branch",
				"--no-basis",
				"A root has no parent.",
				"--unchallenged",
				"No option weighed.",
			);
			werk("accept", "how", "--actor", "you");
			werk(
				"add",
				"branch-child",
				"--title",
				"Branch child",
				"--why",
				"Below.",
				"--parent",
				"how",
				"--who",
				"me",
			);
			werk("accept", "branch-child", "--actor", "you");
		},
	});
	try {
		await page.goto(`${s.url}/p/${s.name}/map/leaf`);
		const hero = page.locator("[data-hero]");
		await hero.locator("[data-remove-open]").click();
		const confirm = hero.locator("[data-confirm]");
		await expect(confirm).toBeVisible();
		await expect(confirm).toContainText(/Remove this card\?/);
		await confirm.getByRole("button", { name: "Remove", exact: true }).click();
		await expect(page.locator('[data-view="missing"]')).toBeVisible();

		await page.goto(`${s.url}/p/${s.name}/map/how`);
		await expect(
			page.locator("[data-hero]").getByRole("heading", { name: "Top branch" }),
		).toBeVisible();
		await page.locator("[data-hero] [data-remove-open]").click();
		const ask = page.locator("[data-hero] [data-confirm]");
		await expect(ask).toBeVisible();
		await expect(
			ask.locator("[data-remove-go]:not([data-reparent])"),
		).toContainText(/\b\d+\b/);
		await expect(ask.locator("[data-remove-cancel]")).toBeVisible();
		await expect(ask.locator("[data-reparent]")).toHaveCount(0);
		await expect(ask).not.toContainText(/move its|children up|child up/i);
		await ask.locator("[data-remove-cancel]").click();
		await expect(ask).toBeHidden();
		await expect(page.locator('[data-tile="branch-child"]')).toBeVisible();
		await page.goto(`${s.url}/p/${s.name}/map/branch-child`);
		await expect(
			page
				.locator("[data-hero]")
				.getByRole("heading", { name: "Branch child" }),
		).toBeVisible();
	} finally {
		await s.stop();
		s.remove();
	}
});
