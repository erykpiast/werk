import { expect, test } from "@playwright/test";
import { site } from "./v5-site.ts";

test("21.5 an accept request without the token is refused", async ({
	page,
}) => {
	const s = await site([
		{ id: "queue", title: "Use a queue", parent: "what", ghost: true },
	]);
	try {
		await page.goto(s.page("queue"));
		const hero = page.locator("[data-hero]");
		await expect(hero.locator("[data-accept]")).toBeVisible();
		const refused = await fetch(`${s.url}/p/proj/api/accept`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: "queue" }),
		});
		expect(
			refused.status,
			"the server refuses the request",
		).toBeGreaterThanOrEqual(400);
		expect(refused.status).toBeLessThan(500);
		await page.reload();
		await expect(hero, "the card still shows as a ghost").toHaveAttribute(
			"data-ghost",
			"",
		);
		await expect(hero.locator("[data-accept]"), "with ✓").toBeVisible();
		await hero.locator("[data-accept]").click();
		await expect(hero, "the card shows as a real card").not.toHaveAttribute(
			"data-ghost",
			"",
		);
		await expect(hero.locator("[data-accept]")).toHaveCount(0);
	} finally {
		s.stop();
	}
});
