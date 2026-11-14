import { expect, test } from "@playwright/test";
import { addCards, decide, need, site } from "./gk-lib.ts";

test("19.3 a sub-card tile shows enough to rank a branch, and its why holds no link", async ({ page }) => {
	const s = await site(["proj"], ({ proj }) => {
		const p = proj!;
		addCards(p, [
			{ id: "billing", title: "Billing", extra: ["--who", "me"] },
			{ id: "billing-rules", title: "Billing rules" },
		]);
		decide(p, "billing");
		addCards(p, [
			{ id: "eur", title: "Invoices use `EUR` format", parent: "billing", why: "Follows [the pricing note](https://example.com) and #billing-rules", extra: ["--who", "you"] },
			{ id: "eur-a", title: "Amounts have two decimals", parent: "eur" },
			{ id: "eur-b", title: "The symbol comes first", parent: "eur" },
			{ id: "price-sheet", title: "The price sheet", kind: "source" },
		]);
		need(p.werk("link", "eur", "price-sheet", "--type", "supported_by", "--why", "the sheet lists EUR").code === 0, "link evidence");
	});
	try {
		await page.goto(s.cardUrl("proj", "billing"));
		const section = page.locator("section.subcards");
		await expect.soft(section.locator("h2"), "a heading with the count of sub-cards").toContainText(/Sub-cards \(1\)/);
		const tile = section.locator('[data-tile="eur"]');
		await expect(tile, "a tile for the sub-card").toBeVisible();
		await expect.soft(tile.locator(".tile-title code"), "EUR is drawn as code").toHaveText("EUR");
		const why = tile.locator(".tile-why");
		await expect.soft(why, "the why line").toContainText("the pricing note");
		await expect.soft(why, "the why line names the reference").toContainText("#billing-rules");
		expect.soft(await why.locator("a").count(), "no link in the why line").toBe(0);
		expect.soft(await tile.locator('a[href="https://example.com"]').count(), "no link to the web address").toBe(0);
		const meta = tile.locator(".tile-meta");
		await expect.soft(meta, "the id").toContainText("#eur");
		await expect.soft(meta.locator('[data-meta="below"]'), "the count of cards below").toContainText(/^2\b/);
		await expect.soft(meta.locator('[data-meta="evidence"]'), "the evidence count").toContainText(/^1\b/);
		await expect.soft(meta.locator(".who"), "the who label").not.toHaveText("");
		await tile.click();
		await expect.soft(page.locator("[data-hero] .hero-title"), "the page of the sub-card opens").toHaveText("Invoices use EUR format");
		expect.soft(page.url().endsWith("/map/eur"), `the address names the card: ${page.url()}`).toBe(true);
	} finally {
		s.stop();
	}
});
