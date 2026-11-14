import { expect, test } from "@playwright/test";
import { serveMap } from "./w-lib18.ts";

const ts = "function f() {\n    const a = 1;\n  return a;\n}\n// " + "long ".repeat(80);
const body = "```TS\n" + ts + "\n```\n\n```nonsense-lang\n  x\n\ty z\n   w\n```\n\n```\n  plain\n    code\n```\n";

test("code fences render in a box with colour chosen by tag", async ({ page }) => {
	const m = await serveMap([["card1", body]]);
	try {
		await m.open(page, "card1");
		const blocks = page.locator("pre");
		await expect(blocks).toHaveCount(3);
		await expect(page.getByText("TS", { exact: true })).toBeVisible();
		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
		await expect(blocks.nth(0).locator("[class*=tok], [class*=hl], span[style]").first()).toBeVisible();
		await expect(blocks.nth(1)).toContainText("y z");
		await expect(blocks.nth(2)).toContainText("code");
		for (let i = 0; i < 3; i++) {
			const t = await blocks.nth(i).evaluate((el) => ({ ov: getComputedStyle(el).overflowX, ws: getComputedStyle(el).whiteSpace }));
			expect(["auto", "scroll"]).toContain(t.ov);
			expect(t.ws).toMatch(/pre/);
		}
		expect(await blocks.nth(2).innerText()).toContain("  plain\n    code");
		expect(await blocks.nth(0).innerText()).toContain("    const a = 1;\n  return a;");
	} finally { m.s.stop(); }
});
