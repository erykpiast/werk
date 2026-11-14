import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./r-lib18.ts";

const long = "x".repeat(300);
const ts = `function f() {\n    const a = 1;\n  return a; // ${long}\n}`;
const odd = `first\n      second\n  third ${long}`;
const none = `alpha\n    beta\n  gamma ${long}`;
const body = ["```TS", ts, "```", "", "```nonsense-lang", odd, "```", "", "```", none, "```"].join("\n");

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const s = await serveMap([{ id: "c1", title: "Fence card", body }]);
	try {
		await openCard(page, s.url, "Fence card");
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3, { timeout: 5000 });
		const texts = [ts, odd, none];
		for (const i of [0, 1, 2]) {
			const box = boxes.nth(i);
			expect(await box.textContent()).toContain(texts[i]);
			const sideways = await box.evaluate((e) => e.scrollWidth > e.clientWidth && /auto|scroll/.test(getComputedStyle(e).overflowX));
			expect(sideways, `box ${i} scrolls sideways`).toBe(true);
		}
		const coloured = await boxes.nth(0).evaluate((e) => {
			const base = getComputedStyle(e).color;
			return [...e.querySelectorAll("span")].some((x) => getComputedStyle(x).color !== base);
		});
		expect(coloured, "the TS box has syntax colour").toBe(true);
		const plain = await boxes.nth(1).evaluate((e) => {
			const base = getComputedStyle(e).color;
			return [...e.querySelectorAll("*")].every((x) => getComputedStyle(x).color === base);
		});
		expect(plain, "the nonsense-lang box is plain text").toBe(true);
		const wrap = (i: number) => boxes.nth(i).locator("xpath=..");
		await expect(wrap(0)).toContainText("TS");
		await expect(wrap(1)).toContainText("nonsense-lang");
		const third = await wrap(2).innerText();
		expect(third.replace(none, "").trim(), "the third box has no corner label").toBe("");
	} finally { s.stop(); }
});
