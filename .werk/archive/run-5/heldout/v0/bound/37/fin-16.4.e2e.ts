import { expect, test } from "@playwright/test";
import { multi } from "./fin-libH.ts";

test("16.4 a write made while the server was down shows after the server restarts", async ({ browser }) => {
	const m = await multi(["alpha"], { alpha: [["first", "First"]] });
	try {
		const page = await browser.newPage();
		const reads: string[] = [];
		await page.goto(`${m.url}/p/alpha/`);
		await expect.soft(page.getByText("First").first(), "the tab shows card First").toBeVisible({ timeout: 3000 });
		m.stopServer();
		const add = m.werk("alpha", "add", "offline-card", "--title", "Added offline", "--actor", "you");
		expect(add.code, add.out).toBe(0);
		const acc = m.werk("alpha", "accept", "offline-card", "--actor", "you");
		expect(acc.code, acc.out).toBe(0);
		await m.startServer();
		page.on("request", (r) => {
			if (r.url().includes("/api/")) reads.push(r.url());
		});
		await expect.soft(page.getByText("Added offline").first(), "the open tab shows Added offline without a reload").toBeVisible({ timeout: 15000 });
		const before = await page.locator("body").innerText();
		reads.length = 0;
		await page.waitForTimeout(1500);
		expect.soft(await page.locator("body").innerText(), "the tab does not change when nothing is written").toBe(before);
		expect.soft(reads, "no further reads while nothing is written").toEqual([]);
	} finally {
		m.cleanup();
	}
});
