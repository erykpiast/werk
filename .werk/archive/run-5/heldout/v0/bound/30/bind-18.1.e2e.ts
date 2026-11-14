import { expect, test } from "@playwright/test";
import { site } from "./bind-lib18.ts";

test("a link with a script scheme renders as written text", async ({ page }) => {
	const s = await site([{ id: "links", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		let dialogs = 0;
		page.on("dialog", async (d) => {
			dialogs++;
			await d.dismiss();
		});
		await page.goto(s.cardUrl("links"));
		const written = page.getByText("[click me](javascript:alert(1))");
		await expect(written).toBeVisible();
		await expect(page.getByRole("link", { name: "click me" })).toHaveCount(0);
		const docs = page.getByRole("link", { name: "docs" });
		await expect(docs).toHaveAttribute("href", "https://example.com/docs");
		const before = page.url();
		await written.click();
		expect(dialogs).toBe(0);
		expect(page.url()).toBe(before);
	} finally {
		s.stop();
	}
});
