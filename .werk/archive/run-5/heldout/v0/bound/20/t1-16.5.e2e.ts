import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("16.5 a ghost card is absent from the header", async ({ page }) => {
	const s = await site({ proj: [{ id: "visible", title: "Visible card" }, { id: "ghost", title: "Ghost card", ghost: true }] });
	try {
		await page.goto(`${s.url}/p/proj/`);
		const search = page.getByRole("searchbox").or(page.getByPlaceholder(/search/i)).first();
		await expect.soft(search, "the header has a search box").toBeVisible({ timeout: 3000 });
		await search.fill("card", { timeout: 1000 }).catch(() => {});
		const results = page.getByRole("option").or(page.getByRole("listitem"));
		await expect.soft(results.filter({ hasText: "Visible card" }).first(), "Visible card is in the results").toBeVisible({ timeout: 1000 });
		await expect.soft(results.filter({ hasText: "Ghost card" }), "Ghost card is not in the results").toHaveCount(0);
		const count = await page.getByTestId("card-count").or(page.getByText(/\b\d+\s+cards?\b/i)).first().innerText({ timeout: 1000 }).catch(() => "");
		expect.soft(/\b\d+\b/.test(count), "the header shows a count of cards").toBe(true);
		expect.soft(count.match(/\d+/)?.[0], "the count holds the real cards only (what, how, Visible card)").toBe("3");
	} finally {
		await s.stop();
	}
});
