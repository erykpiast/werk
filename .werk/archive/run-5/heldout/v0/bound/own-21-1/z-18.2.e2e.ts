import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./z-lib18.ts";

const ts = "const a = 1;\n    const b = 2;\n  const veryLongLine = 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';";
const other = "alpha\n      beta\n  gamma";
const none = "one\n\ttwo\n   three";
const body = ["```TS", ts, "```", "", "```nonsense-lang", other, "```", "", "```", none, "```"].join("\n");

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const s = await serveMap([{ id: "c1", title: "Code card", body }]);
	try {
		await openCard(page, s.url, "Code card");
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3);
		await expect(boxes.nth(0)).toContainText("    const b = 2;");
		await expect(boxes.nth(1)).toHaveText(other);
		await expect(boxes.nth(2)).toHaveText(none);
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
		// Syntax colour only on the TypeScript box.
		expect(await boxes.nth(0).locator("span").count()).toBeGreaterThan(0);
		expect(await boxes.nth(1).locator("span").count()).toBe(0);
		for (let i = 0; i < 3; i++) {
			const overflow = await boxes.nth(i).evaluate((e) => getComputedStyle(e).overflowX);
			expect(["auto", "scroll"]).toContain(overflow);
		}
	} finally { s.stop(); }
});
