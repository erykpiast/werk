import { expect, test } from "@playwright/test";
import { site } from "./fin-lib18.ts";

test("16.5 a ghost card is absent from the header", async ({ page }) => {
	const s = await site([
		{ id: "visible", title: "Visible card" },
		{ id: "ghosty", title: "Ghost card", ghost: true },
	]);
	try {
		// protocol level: the header index holds the real card and not the ghost
		const idx = await (await fetch(`${s.url}/p/proj/api/index`)).text();
		expect.soft(idx, "index holds the real card").toContain("Visible card");
		expect.soft(idx, "index holds no ghost").not.toContain("Ghost card");
		await page.goto(`${s.url}/p/proj/`);
		const search = page.getByRole("searchbox").or(page.getByPlaceholder(/search/i)).first();
		await expect(search, "the header has a search box").toBeVisible({ timeout: 3000 });
		await search.fill("card");
		await expect.soft(page.getByText("Visible card").first(), "Visible card in the results").toBeVisible({ timeout: 2000 });
		expect.soft(await page.locator("body").innerText(), "Ghost card not shown").not.toContain("Ghost card");
	} finally {
		s.stop();
	}
});
