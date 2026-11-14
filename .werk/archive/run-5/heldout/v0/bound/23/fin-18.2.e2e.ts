import { expect, test } from "@playwright/test";
import { site } from "./fin-lib18.ts";

test("18.2 code fences render in a box with colour chosen by tag", async ({ page }) => {
	const long = "x".repeat(300);
	const ts = `const a = 1;\n    if (a) {\n  \tlet b = "${long}";\n}`;
	const nn = `first line\n      deep line ${long}\n  mid`;
	const nt = `plain one\n        plain deep ${long}\n   three`;
	const body = `intro\n\n\`\`\`TS\n${ts}\n\`\`\`\n\n\`\`\`nonsense-lang\n${nn}\n\`\`\`\n\n\`\`\`\n${nt}\n\`\`\`\n`;
	const s = await site([{ id: "host", body }]);
	try {
		await page.goto(s.cardUrl("host"));
		const boxes = page.locator("pre");
		await expect.soft(boxes, "three boxes").toHaveCount(3, { timeout: 3000 });
		if ((await boxes.count()) === 3) {
			const [b1, b2, b3] = [boxes.nth(0), boxes.nth(1), boxes.nth(2)];
			const box1 = await b1.evaluate((e) => e.parentElement?.innerText ?? "");
			expect.soft(box1, "label TS").toContain("TS");
			expect.soft(await b1.locator("span").count(), "TS block has colour spans").toBeGreaterThan(0);
			expect.soft(await b2.evaluate((e) => e.parentElement?.innerText ?? ""), "label nonsense-lang").toContain("nonsense-lang");
			expect.soft(await b2.locator("span").count(), "nonsense-lang block is plain").toBe(0);
			expect.soft(await b3.locator("span").count(), "untagged block is plain").toBe(0);
			expect.soft(await b3.evaluate((e) => (e.parentElement?.innerText ?? "").trim()), "no label on the untagged block").toBe(await b3.innerText());
			for (const [b, code] of [[b1, ts], [b2, nn], [b3, nt]] as const) {
				expect.soft(await b.evaluate((e) => (e as HTMLElement).textContent), "code unchanged incl. indentation").toBe(code);
				expect.soft(await b.evaluate((e) => e.scrollWidth > e.clientWidth && ["auto", "scroll"].includes(getComputedStyle(e).overflowX)), "long line scrolls sideways").toBe(true);
			}
		}
	} finally {
		s.stop();
	}
});
