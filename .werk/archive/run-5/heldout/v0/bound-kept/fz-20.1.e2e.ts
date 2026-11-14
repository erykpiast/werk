import { expect, test } from "@playwright/test";
import { card, multi } from "./fz-lib.ts";

test("20.1 a deep card shows a short path and the full path on hover", async ({ page }) => {
	const m = await multi(["shop"]);
	try {
		card(m, "shop", "area", "Billing area", { parent: "what" });
		card(m, "shop", "docs", "Documents", { parent: "area" });
		card(m, "shop", "invoice-page", "Invoice layout", { parent: "docs" });
		card(m, "shop", "invoice-footer", "Invoice PDF footer", { parent: "invoice-page" });
		await page.setViewportSize({ width: 640, height: 800 });
		await page.goto(`${m.url}/p/shop/map/invoice-footer`);
		const hdr = page.locator("header.hdr");
		await expect(hdr).toBeVisible();
		expect((await hdr.boundingBox())?.width ?? 0, "the pane is narrower than 700px").toBeLessThan(700);
		const line = page.locator(".crumb-line");
		await expect(line.locator("[data-crumb-current]")).toHaveText("Invoice PDF footer");
		// Home, an ellipsis, and the last two segments
		await expect.soft(line.locator(".crumb-ellipsis"), "an ellipsis").toHaveCount(1);
		const text = (await line.innerText()).replace(/\s+/g, " ").trim();
		expect.soft(text, "one line: Home … last two").toBe("Home / … / Invoice layout / Invoice PDF footer");
		const lb = await line.boundingBox();
		expect.soft(lb?.height ?? 99, "the line is one line high").toBeLessThan(40);
		expect.soft(await line.locator("[data-crumb-current]").evaluate((e) => e.tagName), "last segment is not a link").toBe("STRONG");
		expect.soft(await line.locator("[data-crumb-current]").evaluate((e) => getComputedStyle(e).fontWeight), "last segment is bold").toMatch(/^(bold|[6-9]00)$/);
		await line.hover();
		const overlay = page.locator("[data-overlay]");
		await expect(overlay, "an overlay opens").toBeVisible();
		const ob = await overlay.boundingBox();
		const lb2 = await line.boundingBox();
		expect.soft(ob && lb2 && ob.y >= lb2.y + lb2.height - 4 && ob.y <= lb2.y + lb2.height + 20, `the overlay opens just under the line: ${JSON.stringify([ob, lb2])}`).toBe(true);
		const full = (await overlay.innerText()).replace(/\s+/g, " ").trim();
		expect.soft(full, "the overlay holds the full path").toMatch(/Home.*What we build.*Billing area.*Documents.*Invoice layout.*Invoice PDF footer/);
		// the pointer moves into the overlay and the ancestor is clicked
		const target = overlay.locator('[data-crumb="area"]');
		const tb = await target.boundingBox();
		if (!tb) throw new Error("no ancestor segment in the overlay");
		await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 8 });
		await expect(overlay, "the overlay stays while the pointer is in it").toBeVisible();
		await page.mouse.down();
		await page.mouse.up();
		await expect.soft(page).toHaveURL(/\/p\/shop\/map\/area$/);
		await expect.soft(page.locator("[data-crumb-current]"), "the left pane opens the ancestor").toHaveText("Billing area");
	} finally {
		m.cleanup();
	}
});
