import { expect, test } from "@playwright/test";
import { serveMap } from "./w-lib18.ts";

test("a link with a script scheme renders as written text", async ({ page }) => {
	const m = await serveMap([["card1", "Bad [click me](javascript:alert(1)) and [docs](https://example.com/docs)."]]);
	try {
		let ran = false;
		page.on("dialog", async (d) => { ran = true; await d.dismiss(); });
		await m.open(page, "card1");
		await expect(page.getByText("[click me](javascript:alert(1))")).toBeVisible();
		await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
		const docs = page.getByRole("link", { name: "docs" });
		await expect(docs).toHaveAttribute("href", "https://example.com/docs");
		await page.getByText("[click me](javascript:alert(1))").click();
		expect(ran).toBe(false);
	} finally { m.stop(); }
});
