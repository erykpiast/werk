import { expect, test } from "@playwright/test";
import { openCard, served } from "./bw-lib18.ts";

test("a link with a script scheme renders as written text", async ({ page }) => {
	const card = { id: "links", title: "Links card", body: "see [click me](javascript:alert(1)) and [docs](https://example.com/docs) here" };
	const { p, s } = await served([card]);
	try {
		let alerted = false;
		page.on("dialog", async (d) => {
			alerted = true;
			await d.dismiss();
		});
		await openCard(page, p, s, card);
		const body = page.locator("body");
		await expect(body).toContainText("[click me](javascript:alert(1))", { timeout: 5000 });
		await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
		await expect(page.getByRole("link", { name: "click me" })).toHaveCount(0);
		const docs = page.getByRole("link", { name: "docs", exact: true });
		await expect(docs).toHaveAttribute("href", "https://example.com/docs");
		await body.getByText("[click me](javascript:alert(1))").first().click();
		expect(alerted).toBe(false);
	} finally {
		await s.stop();
	}
});
