import { expect, test } from "@playwright/test";
import { site } from "./lib-F18.ts";

test("a link with a script scheme renders as written text", async ({ page }) => {
	const t = await site([{ id: "host", title: "Host", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		let dialog = false;
		page.on("dialog", (d) => {
			dialog = true;
			void d.dismiss();
		});
		await page.goto(t.url("host"));
		const written = page.getByText("[click me](javascript:alert(1))", { exact: false }).first();
		await expect(written).toBeVisible();
		await expect(page.getByRole("link", { name: /click me/ })).toHaveCount(0);
		await expect(written.locator("xpath=ancestor-or-self::a")).toHaveCount(0);
		const docs = page.getByRole("link", { name: "docs", exact: true });
		await expect(docs).toHaveAttribute("href", "https://example.com/docs");
		await written.click();
		expect(dialog).toBe(false);
	} finally {
		await t.s.stop();
	}
});
