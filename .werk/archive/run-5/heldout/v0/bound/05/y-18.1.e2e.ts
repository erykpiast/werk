import { expect, test } from "@playwright/test";
import { openMap } from "./y-lib18.ts";

// a link with a script scheme renders as written text
test("a link with a script scheme renders as written text", async ({ page }) => {
	const { proc, url } = await openMap([{ id: "body-card", title: "Card", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		await page.goto(url);
		await page.getByText("Card").first().click();
		await expect(page.getByText("[click me](javascript:alert(1))")).toBeVisible();
		await expect(page.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com/docs");
		await expect(page.getByRole("link", { name: /click me/ })).toHaveCount(0);
	} finally {
		proc.kill();
	}
});
