// 18.1: a link with a script scheme renders as written text.
import { expect, test } from "@playwright/test";
import { site } from "./hf-site.ts";

test("18.1 script link", async ({ page }) => {
	const s = await site([{ id: "doc", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		let alerted = false;
		page.on("dialog", async (d) => {
			alerted = true;
			await d.dismiss();
		});
		await page.goto(s.cardUrl("doc"));
		await expect(page.getByText("[click me](javascript:alert(1))")).toBeVisible({ timeout: 5000 });
		await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
		await expect(page.getByRole("link", { name: "docs", exact: true })).toHaveAttribute("href", "https://example.com/docs");
		await page.getByText("[click me](javascript:alert(1))").click();
		expect(alerted).toBe(false);
	} finally {
		s.stop();
	}
});
