import { expect, test } from "@playwright/test";
import { openCard, serveProjects } from "./bb-F-e2e-lib.ts";

test("18.3 a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const body = "see map-ghost.\n\nthe word what is plain English\n\nsee #what";
	const h = await serveProjects([
		{ name: "alpha", cards: [{ id: "map-ghost", title: "Map ghost" }, { id: "host", title: "Host card", body }] },
	]);
	try {
		await openCard(page, h.base("alpha"), "Host card");
		const ghost = page.locator("a code", { hasText: /^#map-ghost$/ });
		await expect(ghost).toBeVisible({ timeout: 5000 });
		const para = page.locator("p", { hasText: "see" }).filter({ has: ghost }).first();
		expect((await para.innerText()).trim()).toBe("see #map-ghost.");
		expect(await ghost.evaluate((e) => e.closest("a")?.textContent)).toBe("#map-ghost");
		const second = page.locator("p", { hasText: "the word what is plain English" });
		await expect(second).toBeVisible();
		expect(await second.locator("a").count()).toBe(0);
		await expect(page.locator("a code", { hasText: /^#what$/ })).toBeVisible();
		await ghost.click();
		await expect(page.getByText("Map ghost").first()).toBeVisible({ timeout: 5000 });
		await expect(page).toHaveURL(/map-ghost/);
	} finally {
		h.s.stop();
	}
});
