import { expect, test } from "@playwright/test";
import { card, multi } from "./fz-lib.ts";

// The project switcher is not part of this step's checkout; the person switches by opening the other project's bare address.
test("20.5 two projects keep separate last places and a reload opens the stored card without a jump", async ({ page }) => {
	const m = await multi(["shop", "blog"]);
	try {
		card(m, "shop", "invoice-footer", "Invoice PDF footer");
		card(m, "blog", "comment-rules", "Comment rules");
		const htmlReads: string[] = [];
		page.on("request", (r) => {
			if (r.url().includes("/api/html/")) htmlReads.push(new URL(r.url()).pathname);
		});
		await page.goto(`${m.url}/p/shop/map/invoice-footer`);
		await expect(page.locator("[data-crumb-current]")).toHaveText("Invoice PDF footer");
		await page.goto(`${m.url}/p/blog/map/comment-rules`);
		await expect(page.locator("[data-crumb-current]")).toHaveText("Comment rules");
		await page.goto(`${m.url}/p/shop/`);
		await page.locator("[data-tab=Map]").click();
		await expect.soft(page).toHaveURL(/\/p\/shop\/map\/invoice-footer$/);
		await expect.soft(page.locator("[data-crumb-current]")).toHaveText("Invoice PDF footer");
		await page.goto(`${m.url}/p/blog/`);
		await page.locator("[data-tab=Map]").click();
		await expect.soft(page).toHaveURL(/\/p\/blog\/map\/comment-rules$/);
		await expect.soft(page.locator("[data-crumb-current]")).toHaveText("Comment rules");
		// a reload at the bare address of shop
		htmlReads.length = 0;
		await page.goto(`${m.url}/p/shop/`);
		await expect(page.locator("[data-crumb-current]")).toHaveText("Invoice PDF footer");
		expect.soft(htmlReads.filter((p) => p.endsWith("/home")), `the home card was never read: ${htmlReads}`).toEqual([]);
		expect.soft(htmlReads[0], "the first read is the stored card").toMatch(/\/p\/shop\/api\/html\/card\/invoice-footer$/);
		await expect.soft(page.locator("[data-tab=Map]")).toHaveAttribute("aria-current", "page");
	} finally {
		m.cleanup();
	}
});
