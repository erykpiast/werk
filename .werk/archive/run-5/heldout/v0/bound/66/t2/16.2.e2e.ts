import { expect, test } from "@playwright/test";
import { newHome, Proj, serve } from "./lib-F.ts";

test("an unknown card address shows the not-found page", async ({ page }) => {
	const p = new Proj(newHome());
	p.card({ id: "other" });
	const s = await serve(p);
	try {
		const r = await page.goto(p.cardUrl(s.url, "no-such-card"));
		expect(r?.status()).toBe(404);
		await expect(page.getByText("not found", { exact: false })).toBeVisible();
		await expect(page.getByText("no-such-card")).toHaveCount(0);
		await expect(page.getByRole("heading")).toHaveCount(0);
	} finally {
		await s.stop();
	}
});
