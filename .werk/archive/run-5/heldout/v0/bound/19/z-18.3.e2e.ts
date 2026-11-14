import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./z-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await serveMap([
		{ id: "map-ghost", title: "Ghost card" },
		{ id: "c1", title: "Ref card", body: "see map-ghost. the word what is plain English. see #what" },
	]);
	try {
		await openCard(page, s.url, "Ref card");
		const link = page.getByRole("link", { name: "#map-ghost" });
		await expect(link).toBeVisible();
		expect(await link.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono/i);
		await expect(page.getByRole("link", { name: "#what" })).toBeVisible();
		await expect(page.getByRole("link", { name: /^what$/ })).toHaveCount(0);
		await expect(page.getByText("the word what is plain English")).toBeVisible();
		await expect(page.getByText(/see\s*#map-ghost\./)).toBeVisible();
		await link.click();
		await expect(page.getByText("Ghost card").first()).toBeVisible();
	} finally { s.stop(); }
});
