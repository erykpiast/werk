import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("17.1 home shows what and how side by side", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "kid", { title: "Kid card", why: "A child of what." });
		await page.goto(`${s.url}/p/proj/`);
		const what = page.locator('[data-column="what"]');
		const how = page.locator('[data-column="how"]');
		await expect(what.getByText("What we build").first()).toBeVisible();
		await expect(how.getByText("How we build it").first()).toBeVisible();
		await expect.soft(what.getByText("The requirements of the product.")).toBeVisible();
		await expect.soft(how.getByText("The build rules: how the code is written, tested, run and released.")).toBeVisible();
		await expect.soft(what.getByRole("link", { name: "Kid card" }), "what lists its child").toBeVisible();
		expect.soft(await how.locator("ul").count(), "how has no child list").toBe(0);
		await expect.soft(how.getByText(/no sub-cards|empty/i), "how shows the empty card").toBeVisible();
		const l = await what.boundingBox();
		const r = await how.boundingBox();
		expect(l && r).toBeTruthy();
		if (l && r) {
			expect.soft(Math.abs(l.width - r.width), "equal width").toBeLessThan(2);
			expect.soft(l.x < r.x && Math.abs(l.y - r.y) < 2, "side by side").toBe(true);
			const vp = page.viewportSize();
			expect.soft(r.x + r.width <= (vp?.width ?? 0) && l.y + l.height <= (vp?.height ?? 0) && r.y + r.height <= (vp?.height ?? 0), "both columns inside the viewport").toBe(true);
		}
		const scrolls = await page.evaluate(() => {
			const d = document.documentElement;
			const m = document.querySelector("main");
			return d.scrollHeight > d.clientHeight + 1 || d.scrollWidth > d.clientWidth + 1 || (m ? m.scrollHeight > m.clientHeight + 1 : false);
		});
		expect.soft(scrolls, "no scrolling needed").toBe(false);
	} finally {
		s.cleanup();
	}
});
