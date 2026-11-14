import { expect, test } from "@playwright/test";
import { addCards, decide, need, site } from "./gk-lib.ts";

test("19.2 a metric kill criterion shows as a two-line row, and a depends_on row shows its reason", async ({ page }) => {
	const s = await site(["proj"], ({ proj }) => {
		const p = proj!;
		addCards(p, [
			{ id: "emails", title: "We keep customer emails", extra: ["--who", "me"] },
			{ id: "invoices", title: "Invoices are sent by email", extra: ["--who", "me"] },
		]);
		need(p.werk("link", "invoices", "emails", "--type", "depends_on", "--why", "Sending needs the stored address").code === 0, "link");
		const k = p.werk("kill", "invoices", "--form", "metric", "--source", "billing-db", "--metric", "bounce rate", "--threshold", "5%", "--window", "30 days", "--min-sample", "200");
		need(k.code === 0, `kill: ${k.out}`);
		decide(p, "emails");
		decide(p, "invoices", false);
		addCards(p, [{ id: "send-copy", title: "The email has a plain text copy", parent: "invoices" }]);
	});
	try {
		await page.goto(s.cardUrl("proj", "invoices"));
		const hero = page.locator("[data-hero]");
		const kill = page.locator("section.kill-rows");
		const subs = page.locator("section.subcards");
		await expect(kill, "the kill criteria section").toBeVisible();
		const y = async (l: typeof kill) => (await l.boundingBox())?.y ?? -1;
		const [hy, ky, sy] = [await y(hero), await y(kill), await y(subs)];
		expect.soft(hy < ky && ky < sy, `kill criteria follow the hero and come before the sub-cards: ${hy} ${ky} ${sy}`).toBe(true);
		const row = kill.locator("li.kill-row").first();
		const line1 = row.locator(".kill-line");
		await expect.soft(line1.locator('[data-ring="kill"]'), "a ring on the first line").toBeVisible();
		await expect.soft(line1.locator('[data-chip="state"]'), "a state chip").toBeVisible();
		await expect.soft(line1.locator('[data-chip="trigger"]'), "a trigger chip").toBeVisible();
		const words = await row.locator(".kill-words").innerText();
		for (const w of ["billing-db", "bounce rate", "5%", "30 days", "200"]) expect.soft(words, `the second line holds ${w}`).toContain(w);
		const dep = page.locator('[data-links="Depends on"] li[data-row="emails"]');
		await expect.soft(dep, "the Depends on row holds the id").toContainText("#emails");
		await expect.soft(dep, "the Depends on row holds the title").toContainText("We keep customer emails");
		await expect.soft(dep, "the Depends on row holds the reason").toContainText("Sending needs the stored address");
	} finally {
		s.stop();
	}
});
