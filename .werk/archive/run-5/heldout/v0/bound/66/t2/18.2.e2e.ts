import { expect, test } from "@playwright/test";
import { site } from "./lib-F18.ts";

const ts = "function  f() {\n    return 1; // " + "x".repeat(300) + "\n}";
const non = "  alpha\n\t\tbeta " + "y".repeat(300) + "\n   gamma";
const none = "   one\n      two " + "z".repeat(300) + "\n  three";
const body = `\`\`\`TS\n${ts}\n\`\`\`\n\n\`\`\`nonsense-lang\n${non}\n\`\`\`\n\n\`\`\`\n${none}\n\`\`\``;

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const t = await site([{ id: "host", title: "Host", body }]);
	try {
		await page.goto(t.url("host"));
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3);
		const text = async (i: number) => (await boxes.nth(i).locator("code").first().textContent()) ?? "";
		// The first block: syntax colour spans and a TS label.
		await expect(boxes.nth(0).locator("code span").first()).toBeVisible();
		const colours = await boxes.nth(0).locator("code span").evaluateAll((els) => new Set(els.map((e) => getComputedStyle(e).color)).size);
		expect(colours).toBeGreaterThan(1);
		await expect(boxes.nth(0).locator("xpath=..").getByText("TS", { exact: true })).toBeVisible();
		await expect(boxes.nth(1).locator("xpath=..").getByText("nonsense-lang", { exact: true })).toBeVisible();
		await expect(boxes.nth(1).locator("code span")).toHaveCount(0);
		await expect(boxes.nth(2).locator("code span")).toHaveCount(0);
		expect(await text(0)).toBe(ts);
		expect(await text(1)).toBe(non);
		expect(await text(2)).toBe(none);
		for (let i = 0; i < 3; i++) {
			const sc = await boxes.nth(i).evaluate((e) => ({ over: getComputedStyle(e).overflowX, sw: e.scrollWidth, cw: e.clientWidth }));
			expect(["auto", "scroll"]).toContain(sc.over);
			expect(sc.sw).toBeGreaterThan(sc.cw);
		}
		// The third box has no corner label: the box holds only its code.
		expect(((await boxes.nth(2).locator("xpath=..").innerText()) ?? "").replace(/\s+/g, " ").trim()).toBe(none.replace(/\s+/g, " ").trim());
	} finally {
		await t.s.stop();
	}
});
