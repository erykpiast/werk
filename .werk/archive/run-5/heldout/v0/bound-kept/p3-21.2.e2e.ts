import { expect, test } from "@playwright/test";
import { boot } from "./p3-lib.ts";

test("a pending change to a decided card shows as one inline diff and the person accepts it", async ({
	page,
}) => {
	const s = await boot({
		setup: ({ werk }) => {
			werk(
				"add",
				"retry",
				"--title",
				"Retry policy",
				"--why",
				"Calls fail.",
				"--body",
				"Retry three times.",
				"--who",
				"me",
			);
			werk("accept", "retry", "--actor", "you");
			werk("kill", "retry", "--form", "revisit");
			werk("status", "retry", "decided");
			werk(
				"propose",
				"retry",
				"--ops",
				JSON.stringify([
					{
						tag: "elaborated",
						old: "Retry three times.",
						new: "Retry five times.",
					},
				]),
			);
		},
	});
	try {
		await page.goto(`${s.url}/p/${s.name}/map/retry`);
		const hero = page.locator("[data-hero]");
		await expect(
			hero.getByRole("heading", { name: "Retry policy" }),
		).toBeVisible();
		const accept = hero.locator("[data-accept]");
		await expect(accept).toBeVisible();
		// The ✓ sits in the top right of the card.
		const box = await hero.boundingBox();
		const mark = await accept.boundingBox();
		expect(box && mark).toBeTruthy();
		if (box && mark) {
			expect(mark.x + mark.width).toBeGreaterThan(box.x + box.width * 0.75);
			expect(mark.y).toBeLessThan(box.y + 60);
		}
		await expect(hero.locator("[data-diff-body]")).toHaveCount(1);
		await expect(hero.locator("[data-diff-body] del")).toHaveText("three");
		await expect(hero.locator("[data-diff-body] ins")).toHaveText("five");
		await expect(hero.getByRole("button", { name: /discard/i })).toHaveCount(0);
		await expect(hero.locator("[data-discard]")).toHaveCount(0);

		await accept.click();

		await expect(hero.locator(".body")).toContainText("Retry five times.");
		await expect(hero.locator("[data-diff-body]")).toHaveCount(0);
		await expect(hero.locator("del, ins")).toHaveCount(0);
		await expect(hero.locator("[data-accept]")).toHaveCount(0);
	} finally {
		await s.stop();
		s.remove();
	}
});
