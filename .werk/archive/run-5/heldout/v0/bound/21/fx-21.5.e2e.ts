import { expect, test } from "@playwright/test";
import { site } from "./fx-lib.ts";

test("an accept request without the token is refused", async ({ page }) => {
	const w = await site();
	w.p.add("use-a-queue", ["--title", "Use a queue", "--why", "A queue decouples the stages."]);
	const s = await w.start();
	try {
		await page.goto(s.page("use-a-queue"));
		const hero = page.locator("[data-hero]");
		await expect(hero.locator("[data-accept]")).toBeVisible();
		// The accept goes to the project's change address, as the page sends it, but with no token.
		const r = await fetch(`${s.url}/p/${encodeURIComponent(s.name)}/api/accept`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: "use-a-queue" }),
		});
		expect(r.status, await r.text()).toBe(403);
		await page.reload();
		await expect(hero).toHaveAttribute("data-ghost", "");
		await expect(hero.locator('[data-tag="proposed"]')).toBeVisible();
		await expect(hero.locator("[data-accept]")).toBeVisible();
		await hero.locator("[data-accept]").click();
		await expect(hero).not.toHaveAttribute("data-ghost", "");
		await expect(hero.locator('[data-tag="proposed"]')).toHaveCount(0);
		await expect(hero.locator("[data-remove-open]")).toBeVisible();
	} finally {
		await s.stop();
	}
});
