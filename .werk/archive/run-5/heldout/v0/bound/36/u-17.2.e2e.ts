import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("17.2 clicking a child opens its card and Back returns home", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "kid", { title: "Kid card", why: "A child of what." });
		const home = `${s.url}/p/proj/`;
		await page.goto(home);
		await page.evaluate(() => {
			(window as unknown as { marker: string }).marker = "same page";
		});
		await page.locator('[data-column="what"]').getByRole("link", { name: "Kid card" }).click();
		await expect.soft(page, "address of the card").toHaveURL(`${s.url}/p/proj/map/kid`);
		await expect.soft(page.getByRole("heading", { name: "Kid card" })).toBeVisible();
		await expect.soft(page.getByText("A child of what.")).toBeVisible();
		const marker = () => page.evaluate(() => (window as unknown as { marker?: string }).marker);
		expect.soft(await marker(), "no page load on click").toBe("same page");
		await page.goBack();
		await expect.soft(page, "home address again").toHaveURL(home);
		await expect.soft(page.locator('[data-column="what"]')).toBeVisible();
		await expect.soft(page.locator('[data-column="how"]')).toBeVisible();
		expect.soft(await marker(), "no page load on Back").toBe("same page");
	} finally {
		s.cleanup();
	}
});
