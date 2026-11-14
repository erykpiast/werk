import { expect, test } from "@playwright/test";
import { site } from "./hs-lib18.ts";

const ts = "function  f(a: number) {\n    if (a) {\n\treturn a  +  1; // a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on\n    }\n}";
const odd = "  alpha\n      beta   gamma\n\tdelta // a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on";
const none = "x = 1\n   y  =   2\n        z = 3 # a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on";
const body = `\`\`\`TS\n${ts}\n\`\`\`\n\n\`\`\`nonsense-lang\n${odd}\n\`\`\`\n\n\`\`\`\n${none}\n\`\`\``;

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	test.setTimeout(30000);
	const s = await site([{ id: "fences", body }]);
	try {
		await page.goto(s.cardUrl("fences"));
		const boxes = page.locator("pre");
		await expect(boxes, "the card page shows three code boxes").toHaveCount(3, { timeout: 5000 });
		const text = async (i: number) => (await boxes.nth(i).evaluate((el) => (el as HTMLElement).innerText)).replace(/^(TS|nonsense-lang)\n/, "");
		// The first box has syntax colour (token elements) and the label TS.
		await expect(boxes.nth(0).locator("span")).not.toHaveCount(0);
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
		// The other two boxes are plain text.
		await expect(boxes.nth(1).locator("span")).toHaveCount(0);
		await expect(boxes.nth(2).locator("span")).toHaveCount(0);
		expect(await text(1)).toContain(odd);
		expect(await text(2)).toContain(none);
		expect(await text(0)).toContain(ts);
		for (let i = 0; i < 3; i++) {
			const overflow = await boxes.nth(i).evaluate((el) => getComputedStyle(el).overflowX);
			expect(["auto", "scroll"]).toContain(overflow);
			expect(await boxes.nth(i).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
		}
	} finally {
		s.stop();
	}
});
