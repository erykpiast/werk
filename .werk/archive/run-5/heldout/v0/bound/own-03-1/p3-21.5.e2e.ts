import { expect, test } from "@playwright/test";
import { boot } from "./p3-lib.ts";

test("an accept request without the token is refused", async ({ page }) => {
	const s = await boot({
		setup: ({ werk }) => {
			werk(
				"add",
				"queue",
				"--title",
				"Use a queue",
				"--why",
				"Decouples.",
				"--who",
				"me",
			);
		},
	});
	try {
		const refused = await fetch(`${s.url}/p/${s.name}/api/accept`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: "queue" }),
		});
		expect(refused.status).toBeGreaterThanOrEqual(400);
		expect(refused.status).toBeLessThan(500);
		await page.goto(`${s.url}/p/${s.name}/map/queue`);
		const hero = page.locator("[data-hero]");
		await expect(hero).toHaveAttribute("data-ghost", "");
		await expect(hero.locator("[data-accept]")).toBeVisible();
		await hero.locator("[data-accept]").click();
		await expect(hero).not.toHaveAttribute("data-ghost", "");
		await expect(hero.locator("[data-accept]")).toHaveCount(0);
		await expect(hero.locator("[data-remove-open]")).toBeVisible();
	} finally {
		await s.stop();
		s.remove();
	}
});
