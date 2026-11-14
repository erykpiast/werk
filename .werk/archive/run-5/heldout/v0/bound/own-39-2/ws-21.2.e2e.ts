import { expect, test } from "@playwright/test";
import { site } from "./ws-lib.ts";

test("21.2 a pending change to a decided card shows as one inline diff and the person accepts it", async ({ page }) => {
	const s = await site([{ id: "retry", title: "Retry policy", body: "Retry three times.", who: "me" }]);
	try {
		expect(s.werk("kill", "retry", "--form", "revisit").code).toBe(0);
		const d = s.werk("status", "retry", "decided");
		expect(d.code, d.out).toBe(0);
		const p = s.werk("propose", "retry", "--ops", JSON.stringify([{ tag: "elaborated", old: "Retry three times.", new: "Retry five times." }]), "--sentence", "Five tries now.");
		expect(p.code, p.out).toBe(0);
		await page.goto(s.mapUrl("retry"));
		const hero = page.locator("[data-hero]");
		await expect(hero.locator("[data-accept]"), "✓ in the card").toBeVisible();
		await expect(hero.locator("[data-diff-body]"), "one diff inside the card").toHaveCount(1);
		await expect(page.locator("[data-diff-body]")).toHaveCount(1);
		await expect(hero.locator("[data-diff-body] ins"), "the changed word is marked").toContainText("five");
		await expect(hero.locator("[data-diff-body] del")).toContainText("three");
		await expect(hero.getByRole("button", { name: /discard/i }), "no discard button").toHaveCount(0);
		await expect(hero.getByText(/discard/i)).toHaveCount(0);
		await hero.locator("[data-accept]").click();
		await expect(hero.locator("[data-diff-body]")).toHaveCount(0);
		await expect(hero.locator(".body")).toContainText("Retry five times.");
		await expect(hero.locator("[data-accept]")).toHaveCount(0);
		await expect(hero.locator("ins, del")).toHaveCount(0);
	} finally {
		s.stop();
	}
});
