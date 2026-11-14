import { expect, test } from "@playwright/test";
import { openMap } from "./y-lib18.ts";

// code fences render in a box with colour chosen by tag
test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const { proc, url } = await openMap([{ id: "body-card", title: "Card", body: "```TS\n  const a = 1;\n```\n\n```nonsense-lang\n    x  y\n```\n\n```\n\tplain\n```" }]);
	try {
		await page.goto(url);
		await expect(page.locator("pre")).toHaveCount(3);
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
	} finally {
		proc.kill();
	}
});
