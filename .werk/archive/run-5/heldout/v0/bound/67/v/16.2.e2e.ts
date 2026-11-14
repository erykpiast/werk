import { expect, test } from "@playwright/test";
import { card, serve } from "./lib-g7.ts";

test("16.2 an unknown card address shows the not-found page", async ({ page }) => {
	const s = await serve();
	try {
		card(s.p, "known", "Known card", "known body");
		const res = await page.goto(`${s.url}card/no-such-card`);
		expect(res?.status()).toBe(404);
		await expect(page.getByText(/not found/i).first()).toBeVisible({ timeout: 5000 });
		await expect(page.getByText("Known card")).toHaveCount(0);
		await expect(page.getByText("known body")).toHaveCount(0);
	} finally {
		s.stop();
	}
});
