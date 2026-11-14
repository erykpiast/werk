import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./w-lib18.ts";

test("a link with a script scheme renders as written text", async ({ page }) => {
	const s = await serveMap([{ id: "c1", title: "Link card", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		let dialog = false;
		page.on("dialog", () => {
			dialog = true;
		});
		await openCard(page, s.url, "Link card");
		const written = page.getByText("[click me](javascript:alert(1))");
		await expect(written).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("link", { name: "click me" })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com/docs");
		await written.click();
		expect(dialog).toBe(false);
	} finally {
		s.stop();
	}
});
