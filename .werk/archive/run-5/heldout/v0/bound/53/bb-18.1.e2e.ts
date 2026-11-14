import { expect, test } from "@playwright/test";
import { openCard, serveProjects } from "./bb-F-e2e-lib.ts";

test("18.1 a link with a script scheme renders as written text", async ({ page }) => {
	const body = "[click me](javascript:alert(1)) and [docs](https://example.com/docs)";
	const h = await serveProjects([{ name: "alpha", cards: [{ id: "host", title: "Host card", body }] }]);
	try {
		let dialog = false;
		page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
		await openCard(page, h.base("alpha"), "Host card");
		const written = page.getByText("[click me](javascript:alert(1))");
		await expect(written).toBeVisible({ timeout: 5000 });
		expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);
		expect(await written.evaluate((e) => !!e.closest("a"))).toBe(false);
		const docs = page.getByRole("link", { name: "docs" });
		await expect(docs).toHaveAttribute("href", "https://example.com/docs");
		await written.click();
		await page.waitForTimeout(500);
		expect(dialog).toBe(false);
	} finally {
		h.s.stop();
	}
});
