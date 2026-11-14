import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("17.4 a card added from the command line appears without a reload", async ({ page }) => {
	test.setTimeout(120_000);
	const s = await site(["proj"]);
	try {
		await page.goto(`${s.url}/p/proj/`);
		const what = page.locator('[data-column="what"]');
		await expect(what).toBeVisible();
		await page.evaluate(() => {
			(window as unknown as { marker: string }).marker = "same page";
		});
		s.card("proj", "first", { title: "First added", parent: "what" });
		await expect.soft(what.getByRole("link", { name: "First added" }), "first card appears").toBeVisible({ timeout: 10_000 });
		await s.stop();
		s.card("proj", "second", { title: "Second added", parent: "what" });
		await s.start();
		await expect.soft(what.getByRole("link", { name: "Second added" }), "second card appears after restart").toBeVisible({ timeout: 30_000 });
		const marker = await page.evaluate(() => (window as unknown as { marker?: string }).marker);
		expect.soft(marker, "the page was not reloaded").toBe("same page");
	} finally {
		s.cleanup();
	}
});
