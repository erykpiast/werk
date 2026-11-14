import { expect, test } from "@playwright/test";
import { site } from "./hs-lib18.ts";

test("a link with a script scheme renders as written text", async ({ page }) => {
	test.setTimeout(30000);
	const s = await site([{ id: "links", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		let dialogs = 0;
		page.on("dialog", async (d) => {
			dialogs++;
			await d.dismiss();
		});
		await page.goto(s.cardUrl("links"));
		const written = page.getByText("[click me](javascript:alert(1))");
		await expect(written, "the card page shows the script link as written text").toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("link", { name: "click me" })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com/docs");
		await written.click();
		expect(dialogs).toBe(0);
	} finally {
		s.stop();
	}
});
