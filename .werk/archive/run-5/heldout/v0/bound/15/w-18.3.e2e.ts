import { expect, test } from "@playwright/test";
import { serveMap } from "./w-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const m = await serveMap([
		["map-ghost", "The ghost card."],
		["note", "see map-ghost. The word what is plain English. See #what"],
	]);
	try {
		await m.open(page, "note");
		const link = page.locator("a code, code a").filter({ hasText: "#map-ghost" }).first();
		await expect(link).toBeVisible();
		const para = page.locator("p", { hasText: "see" }).first();
		await expect(para).toContainText("#map-ghost.");
		await expect(page.locator("a", { hasText: /^what$/ })).toHaveCount(0);
		await expect(page.locator("a code, code a").filter({ hasText: "#what" })).toBeVisible();
		await link.click();
		await expect(page.getByText("The ghost card.")).toBeVisible();
	} finally { m.stop(); }
});
