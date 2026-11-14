import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("18.1 a link with a script scheme renders as written text", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "host", { title: "Host", body: "Try [click me](javascript:alert(1)) and [docs](https://example.com/docs) here." });
		let dialog = false;
		page.on("dialog", async (d) => {
			dialog = true;
			await d.dismiss();
		});
		await page.goto(`${s.url}/p/proj/map/host`);
		const body = page.locator(".body");
		await expect(body).toBeVisible();
		await expect.soft(body, "the written text is shown with brackets").toContainText("[click me](javascript:alert(1))");
		expect.soft(await body.locator('a[href^="javascript"]').count(), "no script link").toBe(0);
		expect.soft(await body.getByText("[click me](javascript:alert(1))").locator("xpath=ancestor-or-self::a").count(), "the written text is not inside a link").toBe(0);
		const docs = body.getByRole("link", { name: "docs" });
		await expect.soft(docs, "docs is a link").toBeVisible();
		expect.soft(await docs.getAttribute("href"), "docs links to the web address").toBe("https://example.com/docs");
		await body.getByText("[click me]").click({ timeout: 3000 }).catch(() => {});
		await page.waitForTimeout(300);
		expect.soft(dialog, "no script ran").toBe(false);
		expect.soft(new URL(page.url()).pathname, "the click did not navigate").toBe("/p/proj/map/host");
	} finally {
		s.cleanup();
	}
});
