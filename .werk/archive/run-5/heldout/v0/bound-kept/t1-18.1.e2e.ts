import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("18.1 a link with a script scheme renders as written text", async ({ page }) => {
	const body = "Try [click me](javascript:alert(1)) and read [docs](https://example.com/docs).";
	const s = await site({ proj: [{ id: "links-card", title: "Links card", body }] });
	try {
		let dialog = false;
		page.on("dialog", (d) => {
			dialog = true;
			void d.dismiss();
		});
		await page.goto(s.cardUrl("proj", "links-card"));
		await expect.soft(page.getByText("[click me](javascript:alert(1))"), "the script link shows as written text, brackets included").toBeVisible({ timeout: 3000 });
		expect.soft(await page.locator('a[href^="javascript:" i]').count(), "no link has a script address").toBe(0);
		expect.soft(await page.getByRole("link", { name: "click me" }).count(), "the written text is not a link").toBe(0);
		const docs = page.getByRole("link", { name: "docs", exact: true });
		await expect.soft(docs, "docs is a link").toBeVisible({ timeout: 1000 });
		expect.soft(await docs.getAttribute("href").catch(() => null), "docs points to the web address").toBe("https://example.com/docs");
		await page.getByText("[click me](javascript:alert(1))").click({ timeout: 1000 }).catch(() => {});
		expect.soft(dialog, "no script runs on click").toBe(false);
	} finally {
		await s.stop();
	}
});
