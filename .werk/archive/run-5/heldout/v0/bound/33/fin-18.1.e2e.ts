import { expect, test } from "@playwright/test";
import { site } from "./fin-lib18.ts";

test("18.1 a link with a script scheme renders as written text", async ({ page }) => {
	const s = await site([{ id: "host", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		let dialog = false;
		page.on("dialog", (d) => {
			dialog = true;
			d.dismiss();
		});
		await page.goto(s.cardUrl("host"));
		const written = page.getByText("[click me](javascript:alert(1))");
		await expect.soft(written, "the script link shows as written text").toBeVisible({ timeout: 3000 });
		await expect.soft(page.getByRole("link", { name: "click me" }), "no clickable click me").toHaveCount(0);
		const docs = page.getByRole("link", { name: "docs", exact: true });
		await expect.soft(docs, "docs is a link").toBeVisible({ timeout: 1000 });
		await expect.soft(docs, "docs points to the web address").toHaveAttribute("href", "https://example.com/docs", { timeout: 1000 });
		if (await written.count()) await written.first().click();
		expect.soft(dialog, "no script ran").toBe(false);
	} finally {
		s.stop();
	}
});
