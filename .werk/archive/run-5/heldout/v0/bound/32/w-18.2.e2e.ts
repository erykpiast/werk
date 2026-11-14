import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./w-lib18.ts";

const ts = "function  f() {\n\t  const   x: number = 1;\n        return x;\n}";
const odd = "alpha\n   beta\n\t\tgamma " + "z".repeat(300);
const bare = "  one\n      two\n\tthree";
const body = ["```TS", ts + " // " + "q".repeat(300), "```", "", "```nonsense-lang", odd, "```", "", "```", bare + " " + "y".repeat(300), "```"].join("\n");

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const s = await serveMap([{ id: "c1", title: "Fence card", body }]);
	try {
		await openCard(page, s.url, "Fence card");
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3, { timeout: 3000 });
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
		const texts = await boxes.evaluateAll((els) => els.map((e) => e.textContent ?? ""));
		expect(texts[0]).toContain(ts);
		expect(texts[1]).toContain(odd);
		expect(texts[2]).toContain(bare);
		const colours = async (i: number) => boxes.nth(i).evaluate((e) => new Set([...e.querySelectorAll("*")].map((n) => getComputedStyle(n).color)).size);
		expect(await colours(0)).toBeGreaterThan(1);
		expect(await colours(1)).toBeLessThanOrEqual(1);
		expect(await colours(2)).toBeLessThanOrEqual(1);
		for (let i = 0; i < 3; i++) {
			const scrolls = await boxes.nth(i).evaluate((e) => e.scrollWidth > e.clientWidth);
			expect(scrolls).toBe(true);
		}
	} finally {
		s.stop();
	}
});
