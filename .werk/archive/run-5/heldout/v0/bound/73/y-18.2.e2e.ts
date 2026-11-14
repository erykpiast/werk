import { expect, test } from "@playwright/test";
import { serveMap } from "./y-lib18.ts";

test("code fences render in a box with colour by tag", async ({ page }) => {
	const s = await serveMap([{ id: "c1", title: "Fence card", body: "```TS\n  const a: number = 1;\n      const b = 2;\n```\n\n```nonsense-lang\n  x   y\n```\n\n```\n    plain\n```" }]);
	try {
		await page.goto(s.url);
		// Open the card in the map: the person reaches the card page by the card's title.
		await page.getByText("Fence card").first().click({ timeout: 5000 });
		await expect(page.locator("pre")).toHaveCount(3);
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
	} finally { s.stop(); }
});
