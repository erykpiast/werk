import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("16.4 a write made while the server was down shows after the server restarts", async ({ page }) => {
	test.setTimeout(90_000);
	const s = await site(["alpha"]);
	try {
		s.card("alpha", "first", { title: "First" });
		await page.goto(`${s.url}/p/alpha/`);
		await expect(page.getByRole("link", { name: "First" })).toBeVisible();
		await page.evaluate(() => {
			(window as unknown as { marker: string }).marker = "same page";
		});
		await s.stop();
		s.card("alpha", "offline", { title: "Added offline" });
		await s.start();
		await expect.soft(page.getByRole("link", { name: "Added offline" }), "the tab shows Added offline").toBeVisible({ timeout: 30_000 });
		expect.soft(await page.evaluate(() => (window as unknown as { marker?: string }).marker), "no reload").toBe("same page");
		const before = await page.locator("body").innerText();
		const reads: string[] = [];
		page.on("request", (r) => {
			if (r.url().includes("/api/")) reads.push(r.url());
		});
		await page.waitForTimeout(2000);
		expect.soft(await page.locator("body").innerText(), "no change when nothing is written").toBe(before);
		expect.soft(reads, "no further reads when nothing is written").toEqual([]);
	} finally {
		s.cleanup();
	}
});
