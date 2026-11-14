import { expect, test } from "@playwright/test";
import { site } from "./ws-lib.ts";

test("21.5 an accept request without the token is refused", async ({ page }) => {
	const s = await site([{ id: "queue", title: "Use a queue", ghost: true }]);
	try {
		await page.goto(s.mapUrl("queue"));
		await expect(page.locator("[data-hero] [data-accept]")).toBeVisible();
		const r = await fetch(`${s.url}/p/proj/api/accept`, { method: "POST", body: JSON.stringify({ id: "queue" }) });
		expect(r.status, "refused without the token").toBeGreaterThanOrEqual(400);
		expect(r.status).toBeLessThan(500);
		await page.reload();
		await expect(page.locator("[data-hero]")).toHaveAttribute("data-ghost", "");
		await expect(page.locator("[data-hero] [data-accept]")).toBeVisible();
		await page.locator("[data-hero] [data-accept]").click();
		await expect(page.locator("[data-hero]")).not.toHaveAttribute("data-ghost", "");
		await expect(page.locator("[data-hero] [data-remove-open]")).toBeVisible();
	} finally {
		s.stop();
	}
});
