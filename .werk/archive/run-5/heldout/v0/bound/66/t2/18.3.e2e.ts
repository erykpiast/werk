import { expect, test } from "@playwright/test";
import { site } from "./lib-F18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const t = await site([
		{ id: "map-ghost", title: "Map ghost" },
		{ id: "what2", title: "What two" },
		{ id: "host", title: "Host", body: "see map-ghost. The word what is plain English. And see #what2" },
	]);
	// The step names a card with the id `what`; the base map already holds `what`.
	try {
		await page.goto(t.url("host"));
		const link = page.getByRole("link", { name: "#map-ghost", exact: true });
		await expect(link).toBeVisible();
		expect(await link.locator("code").count() + (await link.evaluate((e) => getComputedStyle(e).fontFamily.includes("mono") ? 1 : 0))).toBeGreaterThan(0);
		await expect(page.getByText("map-ghost. The word what is plain English", { exact: false }).or(page.getByText(/\. The word what is plain English/))).toBeVisible();
		await expect(page.getByRole("link", { name: /^#?what$/ })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#what2", exact: true })).toBeVisible();
		await link.click();
		await expect(page).toHaveURL(/\/card\/map-ghost$/);
		await expect(page.getByText("Map ghost").first()).toBeVisible();
	} finally {
		await t.s.stop();
	}
});
