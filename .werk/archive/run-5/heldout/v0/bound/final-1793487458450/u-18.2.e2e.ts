import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("18.2 code fences render in a box with colour chosen by tag", async ({ page }) => {
	const long = "x".repeat(300);
	const ts = `const a = 1;\n    if (a) {\n  \tlet b = "${long}";\n}`;
	const nn = `first line\n      deep line ${long}\n  mid`;
	const nt = `plain one\n        plain deep ${long}\n   three`;
	const body = `intro\n\n\`\`\`TS\n${ts}\n\`\`\`\n\n\`\`\`nonsense-lang\n${nn}\n\`\`\`\n\n\`\`\`\n${nt}\n\`\`\`\n`;
	const s = await site(["proj"]);
	try {
		s.card("proj", "host", { title: "Host", body });
		await page.goto(`${s.url}/p/proj/map/host`);
		const boxes = page.locator(".body pre");
		await expect(boxes, "three boxes").toHaveCount(3);
		const [b1, b2, b3] = [boxes.nth(0), boxes.nth(1), boxes.nth(2)];
		const wrap = (b: typeof b1) => b.evaluate((e) => e.parentElement as HTMLElement).then(() => b.locator("xpath=.."));
		const w1 = await wrap(b1);
		const w2 = await wrap(b2);
		const w3 = await wrap(b3);
		expect.soft(await w1.locator(".code-tag").innerText(), "label TS").toBe("TS");
		expect.soft(await b1.locator("code span").count(), "TS block has colour").toBeGreaterThan(0);
		expect.soft(await w2.locator(".code-tag").innerText(), "label nonsense-lang").toBe("nonsense-lang");
		expect.soft(await b2.locator("span").count(), "nonsense-lang is plain").toBe(0);
		expect.soft(await w3.locator(".code-tag").count(), "no label on the untagged block").toBe(0);
		expect.soft(await b3.locator("span").count(), "untagged block is plain").toBe(0);
		for (const [b, code, name] of [[b1, ts, "ts"], [b2, nn, "nonsense"], [b3, nt, "untagged"]] as const) {
			expect.soft(await b.evaluate((e) => (e as HTMLElement).textContent), `${name}: code and indentation unchanged`).toBe(code);
			expect.soft(await b.evaluate((e) => e.scrollWidth > e.clientWidth && ["auto", "scroll"].includes(getComputedStyle(e).overflowX)), `${name}: long line scrolls sideways`).toBe(true);
			expect.soft(await b.evaluate((e) => getComputedStyle(e.parentElement as HTMLElement).borderTopWidth !== "0px"), `${name}: boxed`).toBe(true);
		}
	} finally {
		s.cleanup();
	}
});
