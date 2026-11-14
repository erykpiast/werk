import { expect, test } from "@playwright/test";
import { card, serve } from "./lib-g7.ts";

test("16.5 a ghost card is absent from the header", async ({ page }) => {
	const s = await serve();
	try {
		card(s.p, "visible", "Visible card");
		card(s.p, "ghost", "Ghost card", "", { ghost: true });
		await page.goto(s.url);
		const search = page.getByRole("searchbox");
		await search.fill("card", { timeout: 5000 });
		await expect(page.getByText("Visible card").first()).toBeVisible();
		await expect(page.getByText("Ghost card")).toHaveCount(0);
	} finally {
		s.stop();
	}
});
