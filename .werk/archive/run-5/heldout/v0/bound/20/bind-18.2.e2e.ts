import { expect, test } from "@playwright/test";
import { site } from "./bind-lib18.ts";

const TS = "function f() {\n    const x = 1;   // a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on\n      return x;\n}";
const ODD = "  def odd():\n\t\tkeep   this\n      indentation = True";
const PLAIN = "line one\n   line two indented\n         line three";
const body = `Intro\n\n\`\`\`TS\n${TS}\n\`\`\`\n\n\`\`\`nonsense-lang\n${ODD}\n\`\`\`\n\n\`\`\`\n${PLAIN}\n\`\`\``;

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const s = await site([{ id: "fences", body }]);
	try {
		await page.goto(s.cardUrl("fences"));
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3);
		const texts = await boxes.allInnerTexts();
		expect(texts[0]).toBe(TS);
		expect(texts[1]).toBe(ODD);
		expect(texts[2]).toBe(PLAIN);
		// The first block has syntax colour: more than one colour among its tokens.
		const colours = await boxes.nth(0).locator("*").evaluateAll((els) => new Set(els.map((e) => getComputedStyle(e).color)).size);
		expect(colours).toBeGreaterThan(1);
		for (const i of [1, 2]) {
			const plain = await boxes.nth(i).locator("*").evaluateAll((els) => new Set(els.map((e) => getComputedStyle(e).color)).size);
			expect(plain).toBe(1);
		}
		const box = (i: number) => boxes.nth(i).locator("xpath=..");
		await expect(box(0)).toContainText("TS");
		await expect(box(1)).toContainText("nonsense-lang");
		expect((await box(2).innerText()).trim()).toBe(PLAIN.trim());
		// A long line scrolls sideways.
		for (const i of [0, 1, 2]) {
			const overflow = await boxes.nth(i).evaluate((e) => getComputedStyle(e).overflowX);
			expect(["auto", "scroll"]).toContain(overflow);
		}
		const scrolls = await boxes.nth(0).evaluate((e) => e.scrollWidth > e.clientWidth);
		expect(scrolls).toBe(true);
	} finally {
		s.stop();
	}
});
