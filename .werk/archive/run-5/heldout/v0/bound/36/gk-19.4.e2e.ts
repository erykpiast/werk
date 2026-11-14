import { expect, test } from "@playwright/test";
import { addCards, decide, need, site } from "./gk-lib.ts";

test("19.4 a paused card shows the trace that names the postponed card", async ({ page }) => {
	const s = await site(["proj"], ({ proj }) => {
		const p = proj!;
		addCards(p, [
			{ id: "eur-only", title: "Invoices are in EUR only", extra: ["--who", "me"] },
			{ id: "eur-prices", title: "Invoice prices use the EUR format", extra: ["--who", "me"] },
			{ id: "pdf-footer", title: "The PDF footer states the currency", extra: ["--who", "me"] },
		]);
		need(p.werk("link", "eur-prices", "eur-only", "--type", "depends_on", "--why", "prices follow the currency").code === 0, "link 1");
		need(p.werk("link", "pdf-footer", "eur-prices", "--type", "depends_on", "--why", "the footer shows the prices").code === 0, "link 2");
		decide(p, "eur-only");
		decide(p, "eur-prices");
		decide(p, "pdf-footer");
		const r = p.werk("reopen", "eur-only", "--reason", "postponed", "--why", "Not now.");
		need(r.code === 0, `reopen: ${r.out}`);
	});
	try {
		await page.goto(s.cardUrl("proj", "pdf-footer"));
		const hero = page.locator("[data-hero]");
		await expect(hero).toBeVisible();
		const paused = hero.locator('[data-tag="paused"]');
		await expect.soft(paused, "the tag paused").toBeVisible();
		expect.soft(await hero.locator('[data-tag="stale"]').count(), "no tag stale").toBe(0);
		const css = await paused.evaluate((el) => getComputedStyle(el).backgroundColor);
		const [r = 0, g = 1, b = 2] = (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
		expect.soft(Math.abs(r - g) < 8 && Math.abs(g - b) < 8, `the tag is grey: ${css}`).toBe(true);
		const box = await hero.evaluate((el) => {
			const c = getComputedStyle(el);
			return { image: c.backgroundImage, edge: c.borderLeftColor };
		});
		expect.soft(box.image, "diagonal stripes").toMatch(/repeating-linear-gradient\(135deg/);
		const [er = 0, eg = 0, eb = 0] = (box.edge.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
		expect.soft(eg > er && eg > eb, `the left edge keeps the decided colour: ${box.edge}`).toBe(true);
		const block = page.locator('pre[data-trace="paused"]');
		await expect.soft(block, "PAUSED from # the postponed card").toContainText("PAUSED from #eur-only");
		await expect.soft(block, "the reason postponed").toContainText("postponed");
		const text = await block.innerText();
		expect.soft(/eur-prices|Invoice prices use the EUR format/.test(text), `the block names the card between: ${text}`).toBe(true);
		expect.soft(text, "the link type of the last hop").toContain("depends_on");
	} finally {
		s.stop();
	}
});
