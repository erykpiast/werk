import { expect, test } from "@playwright/test";
import { openCard, served } from "./bw-lib18.ts";

const ts = "function  f(a) {\n      return a   +   1; // a very long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on\n  }";
const odd = "  alpha\n\t\tbeta   gamma\n      delta";
const none = "    no tag\n  uneven\n        deeper";
const fence = (tag: string, code: string) => `\`\`\`${tag}\n${code}\n\`\`\``;

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const card = { id: "fences", title: "Fences card", body: [fence("TS", ts), fence("nonsense-lang", odd), fence("", none)].join("\n\n") };
	const { p, s } = await served([card]);
	try {
		await openCard(page, p, s, card);
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3, { timeout: 5000 });
		await expect(boxes.nth(0)).toContainText("TS");
		await expect(boxes.nth(1)).toContainText("nonsense-lang");
		const texts = await boxes.evaluateAll((els) => els.map((e) => (e.querySelector("code") ?? e).textContent ?? ""));
		expect(texts[0]).toContain(ts);
		expect(texts[1]).toContain(odd);
		expect(texts[2]).toContain(none);
		// Syntax colour in the TypeScript box only: more than one colour among its spans.
		const colours = async (i: number) =>
			new Set(await boxes.nth(i).locator("code span, code *").evaluateAll((els) => els.map((e) => getComputedStyle(e).color)));
		expect((await colours(0)).size).toBeGreaterThan(1);
		expect((await colours(1)).size).toBeLessThanOrEqual(1);
		// A long line scrolls sideways.
		for (let i = 0; i < 3; i++) {
			const overflow = await boxes.nth(i).evaluate((e) => getComputedStyle(e).overflowX);
			expect(["auto", "scroll"]).toContain(overflow);
		}
	} finally {
		await s.stop();
	}
});
