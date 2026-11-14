import { expect, test } from "@playwright/test";
import { openCard, serveProjects } from "./bb-F-e2e-lib.ts";

const ts = "function  f() {\n\t  return    1; // a very long line that goes on and on and on and on and on and on and on and on and on and on and on and on\n}";
const non = "  nonsense  indented\n      deeper  line that is long long long long long long long long long long long long long long long long long long long long long";
const plain = "    four spaces\n  two spaces   then   gaps and a long line long long long long long long long long long long long long long long long long long long";
const body = `\`\`\`TS\n${ts}\n\`\`\`\n\n\`\`\`nonsense-lang\n${non}\n\`\`\`\n\n\`\`\`\n${plain}\n\`\`\``;

test("18.2 code fences render in a box with colour chosen by tag", async ({ page }) => {
	const h = await serveProjects([{ name: "alpha", cards: [{ id: "host", title: "Host card", body }] }]);
	try {
		await openCard(page, h.base("alpha"), "Host card");
		const boxes = page.locator("pre");
		await expect(boxes).toHaveCount(3, { timeout: 5000 });
		const texts = await boxes.evaluateAll((els) => els.map((e) => (e.querySelector("code") ?? e).textContent));
		expect(texts[0]).toContain(ts);
		expect(texts[1]).toContain(non);
		expect(texts[2]).toContain(plain);
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
		// First box has coloured tokens; the others are one colour.
		const colours = async (i: number) =>
			boxes.nth(i).evaluate((e) => new Set([...e.querySelectorAll("span")].map((s) => getComputedStyle(s).color)).size);
		expect(await colours(0)).toBeGreaterThan(1);
		expect(await colours(1)).toBeLessThanOrEqual(1);
		expect(await colours(2)).toBeLessThanOrEqual(1);
		for (let i = 0; i < 3; i++) {
			const o = await boxes.nth(i).evaluate((e) => getComputedStyle(e).overflowX);
			expect(["auto", "scroll"]).toContain(o);
			const ws = await boxes.nth(i).evaluate((e) => getComputedStyle(e).whiteSpace);
			expect(ws).toMatch(/^pre/);
		}
	} finally {
		h.s.stop();
	}
});
