import { expect, test } from "@playwright/test";
import { moved, planned, site } from "./ws-lib.ts";

test("33.1 the Board tab shows five columns with the tickets in plan order", async ({ page }) => {
	const s = await site([{ id: "alpha", title: "Alpha" }]);
	try {
		s.board(
			planned("app/01", "Ticket one"),
			moved("app/01", "building"),
			moved("app/01", "merging"),
			moved("app/01", "done"),
			planned("app/02", "Ticket two"),
			moved("app/02", "building"),
			moved("app/02", "merging"),
			planned("app/03", "Ticket three"),
			moved("app/03", "building"),
			planned("app/04", "Ticket four"),
			planned("app/05", "Ticket five", { column: "blocked", reason: "waits for the plan" }),
			// a second ticket in ready, planned after ticket 4
			planned("app/06", "Ticket six"),
		);
		await page.setViewportSize({ width: 1800, height: 900 });
		await page.goto(`${s.url}/p/proj/map`);
		await page.getByRole("button", { name: "Board" }).click();
		await expect(page, "the address bar shows a board address under the project").toHaveURL(`${s.url}/p/proj/board`);
		const columns = page.locator("[data-column]");
		await expect(columns).toHaveCount(5);
		await expect(columns.locator(".column-head")).toHaveText([/blocked/, /ready/, /building/, /merging/, /done/]);
		await expect(page.locator('[data-column="done"] [data-ticket]')).toHaveText([/Ticket one/]);
		await expect(page.locator('[data-column="merging"] [data-ticket]')).toHaveText([/Ticket two/]);
		await expect(page.locator('[data-column="building"] [data-ticket]')).toHaveText([/Ticket three/]);
		await expect(page.locator('[data-column="ready"] [data-ticket]'), "plan order in one column").toHaveText([/Ticket four/, /Ticket six/]);
		await expect(page.locator('[data-column="blocked"] [data-ticket]')).toHaveText([/Ticket five/]);
		for (const c of await columns.all()) expect((await c.boundingBox())?.width).toBeGreaterThanOrEqual(200);
		// narrow: less than five columns wide
		await page.setViewportSize({ width: 700, height: 900 });
		const board = page.locator("[data-board]");
		await expect.poll(async () => board.evaluate((el) => el.scrollWidth > el.clientWidth), "the board scrolls sideways").toBe(true);
		for (const c of await columns.all()) expect((await c.boundingBox())?.width).toBeGreaterThanOrEqual(199.5);
		expect(await board.evaluate((el) => getComputedStyle(el).overflowX)).toMatch(/auto|scroll/);
	} finally {
		s.stop();
	}
});
