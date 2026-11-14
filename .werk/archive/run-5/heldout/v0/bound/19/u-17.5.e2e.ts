import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("17.5 the address of a view that is not built is not found", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		const board = await page.goto(`${s.url}/p/proj/board`);
		expect.soft(board?.status(), "board address answers 404").toBe(404);
		await expect.soft(page.locator("body"), "board page says not found").toContainText(/not found/i);
		const other = await page.goto(`${s.url}/p/proj/nonsense-view`);
		expect.soft(other?.status(), "unknown view answers 404").toBe(404);
		await expect.soft(page.locator("body"), "unknown view says not found").toContainText(/not found/i);
		await page.goto(`${s.url}/p/proj/map/no-such-card`);
		await expect.soft(page.locator("body"), "missing card page says so").toContainText(/no card with the id no-such-card|card.*not found|not found/i, { timeout: 10_000 });
	} finally {
		s.cleanup();
	}
});
