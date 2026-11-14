import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

const ts = ["function f() {", "      const answer = 42; // a very long line that goes on and on and on and on and on and on and on and on and on and on and on and on", "\treturn answer;", "}"].join("\n");
const odd = ["  first    line", "        deep   indent with a long tail that goes on and on and on and on and on and on and on and on and on and on and on and on and on", "   back"].join("\n");
const plain = ["    four spaces and a long long long long long long long long long long long long long long long long long long long long line", "  two", "\t\ttabs"].join("\n");

test("18.2 code fences render in a box with colour chosen by tag", async ({ page }) => {
	const body = `Intro\n\n\`\`\`TS\n${ts}\n\`\`\`\n\nmiddle\n\n\`\`\`nonsense-lang\n${odd}\n\`\`\`\n\nlast\n\n\`\`\`\n${plain}\n\`\`\`\n`;
	const s = await site({ proj: [{ id: "code-card", title: "Code card", body }] });
	try {
		await page.goto(s.cardUrl("proj", "code-card"));
		const boxes = page.locator("pre");
		await expect.soft(boxes, "three code boxes").toHaveCount(3, { timeout: 3000 });
		const n = await boxes.count();
		const texts: string[] = [];
		for (let i = 0; i < n; i++) texts.push(await boxes.nth(i).locator("code").first().textContent().then((t) => t ?? "").catch(() => ""));
		expect.soft(texts[0], "block 1 keeps its code and indentation").toBe(ts);
		expect.soft(texts[1], "block 2 keeps its full code and indentation").toBe(odd);
		expect.soft(texts[2], "block 3 keeps its full code and indentation").toBe(plain);
		const wrap = (i: number) => boxes.nth(i).locator("xpath=ancestor-or-self::*[self::pre or contains(@class,'code')][1]");
		const label = (i: number, t: string) => page.locator(`pre:nth-of-type(${i + 1}), figure, div`).filter({ has: boxes.nth(i) }).getByText(t, { exact: true });
		expect.soft(await label(0, "TS").count(), "block 1 shows the corner label TS").toBeGreaterThan(0);
		expect.soft(await label(1, "nonsense-lang").count(), "block 2 shows the label nonsense-lang").toBeGreaterThan(0);
		const coloured = async (i: number) => boxes.nth(i).evaluate((el) => new Set([...el.querySelectorAll("*")].map((e) => getComputedStyle(e).color)).size);
		if (n >= 3) {
			expect.soft(await coloured(0), "block 1 has syntax colours").toBeGreaterThan(1);
			expect.soft(await coloured(1), "block 2 is plain").toBe(1);
			expect.soft(await coloured(2), "block 3 is plain").toBe(1);
			for (let i = 0; i < 3; i++) {
				const o = await wrap(i).evaluate((el) => getComputedStyle(el).overflowX);
				expect.soft(["auto", "scroll"], `block ${i + 1} scrolls sideways`).toContain(o);
			}
		}
	} finally {
		await s.stop();
	}
});
