// 18.2: code fences render in a box with colour chosen by tag, indentation kept.
import { expect, test } from "@playwright/test";
import { site } from "./hf-site.ts";

const long = "x".repeat(300);
const ts = `function f() {\n      const a = 1;\n  return a; // ${long}\n}`;
const odd = `  alpha\n      beta ${long}\n gamma`;
const bare = `    one\n  two ${long}\n three`;
const body = `\`\`\`TS\n${ts}\n\`\`\`\n\n\`\`\`nonsense-lang\n${odd}\n\`\`\`\n\n\`\`\`\n${bare}\n\`\`\``;

test("18.2 code fences", async ({ page }) => {
	const s = await site([{ id: "code", body }]);
	try {
		await page.goto(s.cardUrl("code"));
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3, { timeout: 5000 });
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
		// colour only in the first box
		expect(await boxes.nth(0).locator("span[class], span[style]").count()).toBeGreaterThan(0);
		expect(await boxes.nth(1).locator("span[class], span[style]").count()).toBe(0);
		expect(await boxes.nth(2).locator("span[class], span[style]").count()).toBe(0);
		for (const [i, text] of [ts, odd, bare].entries()) {
			expect(await boxes.nth(i).locator("code").textContent()).toBe(text);
			const overflow = await boxes.nth(i).evaluate((el) => getComputedStyle(el).overflowX);
			expect(["auto", "scroll"]).toContain(overflow);
		}
	} finally {
		s.stop();
	}
});
