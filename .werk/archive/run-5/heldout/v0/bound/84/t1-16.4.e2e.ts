import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("16.4 a write made while the server was down shows after the server restarts", async ({ page }) => {
	const s = await site({ alpha: [{ id: "first", title: "First" }] });
	try {
		const port = Number(new URL(s.url).port);
		await page.goto(`${s.url}/p/alpha/`);
		await expect.soft(page.getByText("First").first(), "the tab shows the map of alpha with First").toBeVisible({ timeout: 3000 });
		const reads: string[] = [];
		await s.stop();
		expect(s.werk("alpha", "add", "offline-card", "--title", "Added offline", "--actor", "you").code).toBe(0);
		expect(s.werk("alpha", "accept", "offline-card", "--actor", "you").code).toBe(0);
		page.on("request", (r) => {
			if (r.url().includes("/api/")) reads.push(r.url());
		});
		await s.start(port);
		await expect.soft(page.getByText("Added offline").first(), "the open tab shows Added offline without a reload").toBeVisible({ timeout: 8000 });
		const n = reads.length;
		await page.waitForTimeout(1500);
		expect.soft(reads.length, "the tab does not read again when nothing is written").toBe(n);
	} finally {
		await s.stop();
	}
});
