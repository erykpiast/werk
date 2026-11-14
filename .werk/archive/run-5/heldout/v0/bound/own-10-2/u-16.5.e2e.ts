import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("16.5 a ghost card is absent from the header", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "visible", { title: "Visible card" });
		s.card("proj", "ghosty", { title: "Ghost card", ghost: true });
		await page.goto(`${s.url}/p/proj/`);
		const search = page.getByRole("searchbox").or(page.getByPlaceholder(/search/i)).first();
		await expect(search, "the header has a search box").toBeVisible({ timeout: 3000 });
		await search.fill("card");
		await expect.soft(page.getByText("Visible card").first(), "Visible card in the results").toBeVisible({ timeout: 3000 });
		expect.soft(await page.locator("body").innerText(), "Ghost card not shown").not.toContain("Ghost card");
		const header = await page.locator("header").innerText();
		const m = header.match(/(\d+)\s+cards?\b/i);
		expect.soft(m, "the header shows a card count").toBeTruthy();
		// what, how and Visible card are the real cards; the ghost is not counted.
		if (m) expect.soft(Number(m[1]), "the count leaves out the ghost").toBe(3);
	} finally {
		s.cleanup();
	}
});
