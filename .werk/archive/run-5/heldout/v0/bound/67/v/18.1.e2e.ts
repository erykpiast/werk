import { expect, test } from "@playwright/test";
import { card, openCard, serve } from "./lib-g7.ts";

test("18.1 a script-scheme link renders as written text", async ({ page }) => {
	const s = await serve();
	try {
		card(s.p, "links", "Links card", "[click me](javascript:alert(1)) and [docs](https://example.com/docs)");
		let dialog = false;
		page.on("dialog", (d) => {
			dialog = true;
			void d.dismiss();
		});
		await openCard(page, s.url, "Links card");
		const written = page.getByText("[click me](javascript:alert(1))");
		await expect(written).toBeVisible({ timeout: 5000 });
		await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
		const docs = page.getByRole("link", { name: "docs" });
		await expect(docs).toHaveAttribute("href", "https://example.com/docs");
		await written.click();
		expect(dialog).toBe(false);
	} finally {
		s.stop();
	}
});
