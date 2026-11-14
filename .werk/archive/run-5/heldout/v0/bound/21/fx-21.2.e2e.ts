import { expect, test } from "@playwright/test";
import { site } from "./fx-lib.ts";

test("a pending change to a decided card shows as one inline diff and the person accepts it", async ({ page }) => {
	const w = await site();
	const p = w.p;
	p.real("retry", ["--title", "Retry policy", "--body", "Retry three times.", "--who", "me", "--no-basis", "--unchallenged"]);
	for (const args of [
		["kill", "retry", "--form", "revisit"],
		["status", "retry", "decided"],
		["propose", "retry", "--ops", JSON.stringify([{ tag: "elaborated", old: "Retry three times.", new: "Retry five times." }]), "--sentence", "Five tries are safer."],
	]) {
		const r = p.werk(...args);
		expect(r.code, r.out).toBe(0);
	}
	const s = await w.start();
	try {
		await page.goto(s.page("retry"));
		const hero = page.locator("[data-hero]");
		await expect(hero).toContainText("Retry policy");
		await expect(hero.locator("[data-accept]")).toBeVisible();
		await expect(hero.locator("[data-accept]")).toHaveText("✓");
		// One diff inside the card, with the changed word marked.
		await expect(hero.locator("[data-diff-body]")).toHaveCount(1);
		await expect(hero.locator("[data-diff-body] del")).toHaveText("three");
		await expect(hero.locator("[data-diff-body] ins")).toHaveText("five");
		await expect(hero.locator("del")).toHaveCount(1);
		await expect(hero.locator("ins")).toHaveCount(1);
		// No discard button.
		await expect(hero.getByRole("button", { name: /discard/i })).toHaveCount(0);
		await expect(page.locator("[data-discard]")).toHaveCount(0);

		await hero.locator("[data-accept]").click();

		await expect(hero.locator(".body")).toHaveText("Retry five times.");
		await expect(hero.locator("[data-diff-body]")).toHaveCount(0);
		await expect(hero.locator("del, ins")).toHaveCount(0);
		await expect(hero.locator("[data-accept]")).toHaveCount(0);
	} finally {
		await s.stop();
	}
});
