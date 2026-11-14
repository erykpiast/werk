import { expect, test } from "@playwright/test";
import { addCards, headerCount, searchBox, site } from "./gk-lib.ts";

test("16.5 a ghost card is absent from the header", async ({ page }) => {
	const s = await site(["proj"], ({ proj }) => {
		addCards(proj!, [
			{ id: "visible", title: "Visible card" },
			{ id: "ghosty", title: "Ghost card", ghost: true },
		]);
	});
	try {
		await page.goto(`${s.url}/p/proj/map`);
		const box = searchBox(page);
		await expect(box, "the header has a search box").toBeVisible({ timeout: 5000 });
		const count = await headerCount(page);
		await box.fill("card");
		await expect.soft(page.getByText("Visible card").first(), "Visible card in the results").toBeVisible();
		expect.soft(await page.locator("body").innerText(), "Ghost card not in the results").not.toContain("Ghost card");
		expect.soft(count, "the header shows a count of cards").toBeDefined();
		// the roots what and how and Visible card are real: the ghost is not in the count
		expect.soft(count, "the count excludes the ghost").toBe(3);
	} finally {
		s.stop();
	}
});
