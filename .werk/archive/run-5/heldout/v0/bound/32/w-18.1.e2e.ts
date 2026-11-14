import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./w-lib18.ts";

test("a link with a script scheme renders as written text", async ({ page }) => {
	const s = await serveMap([{ id: "c1", title: "Link card", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		let dialog = false;
		page.on("dialog", async (d) => { dialog = true; await d.dismiss(); });
		await openCard(page, s.url, "Link card");
		await expect(page.getByText("[click me](javascript:alert(1))")).toBeVisible({ timeout: 3000 });
		await expect(page.getByRole("link", { name: "click me" })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com/docs");
		await page.getByText("[click me](javascript:alert(1))").click();
		expect(dialog).toBe(false);
	} finally {
		s.stop();
	}
});
