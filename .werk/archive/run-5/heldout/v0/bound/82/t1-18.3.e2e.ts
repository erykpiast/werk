import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("18.3 a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const body = "see map-ghost. The word what is plain English. Also see #what";
	const s = await site({ proj: [{ id: "map-ghost", title: "Map ghost" }, { id: "what2", title: "x" }, { id: "talker", title: "Talker", body }] });
	try {
		// `what` is made by init already; the card page of "talker" holds the sentences.
		await page.goto(s.cardUrl("proj", "talker"));
		const mapGhost = page.getByRole("link", { name: "#map-ghost" });
		await expect.soft(mapGhost, "#map-ghost is a link").toBeVisible({ timeout: 3000 });
		expect.soft(await mapGhost.locator("code").count(), "#map-ghost is monospace").toBeGreaterThan(0);
		await expect.soft(page.locator("body"), "the full stop after the link is plain text").toContainText("#map-ghost.");
		expect.soft(await page.getByRole("link", { name: "map-ghost." }).count(), "the full stop is not inside the link").toBe(0);
		expect.soft(await page.getByRole("link", { name: /^what$/ }).count(), "the bare word what is not a link").toBe(0);
		const hashWhat = page.getByRole("link", { name: "#what", exact: true });
		await expect.soft(hashWhat, "#what is a link").toBeVisible({ timeout: 1000 });
		expect.soft(await hashWhat.locator("code").count(), "#what is monospace").toBeGreaterThan(0);
		await mapGhost.click({ timeout: 1000 }).catch(() => {});
		await expect.soft(page.getByText("Map ghost").first(), "the map opens the card map-ghost").toBeVisible({ timeout: 2000 });
	} finally {
		await s.stop();
	}
});
