import { expect, test } from "@playwright/test";
import { newHome, Proj, serve } from "./lib-F.ts";

test("a ghost card is absent from the header", async ({ page }) => {
	const p = new Proj(newHome());
	p.card({ id: "visible", title: "Visible card" });
	p.card({ id: "ghost", title: "Ghost card", ghost: true });
	const s = await serve(p);
	try {
		await page.goto(p.mapUrl(s.url));
		const search = page.getByRole("searchbox").or(page.getByPlaceholder(/search/i)).first();
		await search.fill("card");
		await expect(page.getByText("Visible card").first()).toBeVisible();
		await expect(page.getByText("Ghost card")).toHaveCount(0);
		const count = page.getByTestId("card-count").or(page.locator("header").getByText(/\d+\s+cards?/i)).first();
		await expect(count).toBeVisible();
		await expect(count).toContainText("1");
		await expect(count).not.toContainText("2");
	} finally {
		await s.stop();
	}
});
