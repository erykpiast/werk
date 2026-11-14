import { expect, test } from "@playwright/test";
import { addCards, decide, need, site } from "./gk-lib.ts";

test("19.1 a stale card's page names stale in words and keeps its status colour", async ({ page }) => {
	const s = await site(["proj"], ({ proj }) => {
		const p = proj!;
		addCards(p, [
			{ id: "per-seat", title: "We charge per seat", extra: ["--who", "me"] },
			{ id: "invoice-seats", title: "The invoice shows the seat count", extra: ["--who", "me"] },
		]);
		need(p.werk("link", "invoice-seats", "per-seat", "--type", "depends_on", "--why", "The count comes from the seats.").code === 0, "link");
		decide(p, "per-seat");
		decide(p, "invoice-seats");
		const r = p.werk("reopen", "per-seat", "--reason", "invalidated", "--why", "Charging moves to usage.");
		need(r.code === 0, `reopen: ${r.out}`);
	});
	try {
		await page.goto(s.cardUrl("proj", "invoice-seats"));
		const hero = page.locator("[data-hero]");
		await expect(hero, "the hero box").toBeVisible();
		const tags = (await hero.locator(".tags > *").allInnerTexts()).map((t) => t.trim());
		expect.soft(tags.slice(0, 4), "the row of tags: id, kind, status, stale").toEqual(["#invoice-seats", "card", "decided", "stale"]);
		const css = await hero.evaluate((el) => {
			const c = getComputedStyle(el);
			return { bg: c.backgroundColor, edge: c.borderLeftColor };
		});
		const num = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
		const [br = 0, bg = 0, bb = 0] = num(css.bg);
		expect.soft(br > 200 && br - bg > 20 && br - bb > 20, `the whole box is tinted red: ${css.bg}`).toBe(true);
		const [er = 0, eg = 0, eb = 0] = num(css.edge);
		expect.soft(eg > er && eg > eb, `the left edge shows the decided colour (green): ${css.edge}`).toBe(true);
		await expect.soft(hero, "edge is the decided status").toHaveAttribute("data-edge", "decided");
		const block = page.locator('pre[data-trace="stale"]');
		await expect.soft(block, "a STALE from # block").toContainText("STALE from #per-seat, invalidated");
		await expect.soft(block, "the sentence of the reason").toContainText("Charging moves to usage.");
	} finally {
		s.stop();
	}
});
