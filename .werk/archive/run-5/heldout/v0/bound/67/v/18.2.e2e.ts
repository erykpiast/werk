import { expect, test } from "@playwright/test";
import { card, openCard, serve } from "./lib-g7.ts";

test("18.2 code fences render in a box with colour chosen by tag", async ({ page }) => {
	const s = await serve();
	try {
		const long = "x".repeat(300);
		const body = [
			"```TS",
			`const a = 1;\n    const longLine = "${long}";\n  const b = 2;`,
			"```",
			"",
			"```nonsense-lang",
			`  odd  indent\n      deeper ${long}`,
			"```",
			"",
			"```",
			`   plain block\n  ${long}`,
			"```",
		].join("\n");
		card(s.p, "fences", "Fences card", body);
		await openCard(page, s.url, "Fences card");
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3, { timeout: 5000 });
		await expect(boxes.nth(0)).toContainText("const a = 1;");
		await expect(boxes.nth(0).locator("span").first()).toBeVisible();
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
		await expect(boxes.nth(1).locator("span")).toHaveCount(0);
		await expect(boxes.nth(2).locator("span")).toHaveCount(0);
		for (let i = 0; i < 3; i++) {
			const scrolls = await boxes.nth(i).evaluate((e) => e.scrollWidth > e.clientWidth);
			expect(scrolls, `box ${i} scrolls sideways`).toBe(true);
		}
		expect(await boxes.nth(2).innerText()).toContain("   plain block");
		expect(await boxes.nth(0).innerText()).toContain("    const longLine");
	} finally {
		s.stop();
	}
});
