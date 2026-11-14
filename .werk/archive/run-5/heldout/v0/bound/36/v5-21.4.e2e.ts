import { expect, test } from "@playwright/test";
import { site } from "./v5-site.ts";

test("21.4 removal offers the right answers for a card with no children and for a card with no parent", async ({
	page,
}) => {
	const s = await site([{ id: "leaf-card", title: "Leaf card", parent: "what" }], (p) => {
		// A card with no parent: only the top card "how" has none, so the person gives it the title "Top branch".
		p.must("propose", "how", "--title", "Top branch", "--no-basis", "the top card has no parent", "--unchallenged", "no option weighed");
				p.must("kill", "how", "--form", "revisit");
		p.must("accept", "how", "--actor", "you");
		p.must("add", "branch-child", "--title", "Branch child", "--parent", "how");
		p.must("accept", "branch-child", "--actor", "you");
	});
	try {
		await page.goto(s.page("leaf-card"));
		const hero = page.locator("[data-hero]");
		await hero.locator("[data-remove-open]").click();
		const confirm = hero.locator("[data-confirm]");
		await expect(confirm, "one plain question to remove it").toBeVisible();
		await expect(confirm).toContainText("Remove this card?");
		await confirm.getByRole("button", { name: "Remove", exact: true }).click();
		await expect(
			page.locator('[data-view="missing"]'),
			"Leaf card leaves the map",
		).toBeVisible();

		await page.goto(s.page("how"));
		const top = page.locator("[data-hero]");
		await top.locator("[data-remove-open]").click();
		const ask = top.locator("[data-confirm]");
		await expect(ask).toBeVisible();
		const buttons = ask.getByRole("button");
		const texts = await buttons.allInnerTexts();
		expect(texts.length, `two answers: ${texts}`).toBe(2);
		expect(texts[0], "remove the card and its subtree, with a count").toMatch(
			/\d/,
		);
		expect(texts[0]).toMatch(/remove/i);
		expect(texts[1]).toMatch(/cancel/i);
		await expect(ask, "no move-up answer").not.toContainText(/\bmove\b/i);
		await buttons.nth(1).click();
		await page.goto(s.page("how"));
		await expect(
			page.locator("[data-hero]").getByRole("heading", { name: "Top branch" }),
		).toBeVisible();
		await expect(
			page.locator('[data-tile="branch-child"]'),
			"Branch child stays",
		).toBeVisible();
	} finally {
		s.stop();
	}
});
