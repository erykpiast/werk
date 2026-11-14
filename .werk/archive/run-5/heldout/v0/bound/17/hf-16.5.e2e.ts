// 16.5: a ghost card is absent from the header search and count.
import { expect, test } from "@playwright/test";
import { site } from "./hf-site.ts";

test("16.5 ghost absent", async ({ page }) => {
	const s = await site([
		{ id: "visible", body: "x" },
		{ id: "ghost", ghost: true },
	]);
	try {
		await page.goto(s.url);
		const box = page.getByRole("searchbox");
		await box.fill("card");
		await expect(page.getByText("Title of visible")).toBeVisible({ timeout: 5000 });
		await expect(page.getByText("Title of ghost")).toHaveCount(0);
		const count = (await page.getByTestId("card-count").textContent()) ?? "";
		// the base map holds what and how; the one real card makes three
		expect(count).toMatch(/\b3\b/);
	} finally {
		s.stop();
	}
});
