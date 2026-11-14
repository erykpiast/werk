import { expect, test } from "@playwright/test";
import { serveMap } from "./y-lib18.ts";

test("a script-scheme link renders as written text", async ({ page }) => {
	const s = await serveMap([{ id: "c1", title: "Links card", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
	try {
		await page.goto(s.url);
		// Open the card in the map: the person reaches the card page by the card's title.
		await page.getByText("Links card").first().click({ timeout: 5000 });
		await expect(page.getByText("[click me](javascript:alert(1))")).toBeVisible();
		await expect(page.getByRole("link", { name: "click me" })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com/docs");
	} finally { s.stop(); }
});
