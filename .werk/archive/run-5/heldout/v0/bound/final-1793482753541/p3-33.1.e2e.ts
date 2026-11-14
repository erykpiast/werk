import { expect, test } from "@playwright/test";
import { fiveTickets, id, planned } from "./p3-board-lib.ts";
import { boot } from "./p3-lib.ts";

test("the Board tab shows five columns with the tickets in plan order", async ({
	page,
}) => {
	const s = await boot();
	try {
		s.board(...fiveTickets());
		await page.setViewportSize({ width: 1400, height: 900 });
		await page.goto(`${s.url}/p/${s.name}/map`);
		await page.getByRole("button", { name: "Board" }).click();
		await expect(page).toHaveURL(`${s.url}/p/${s.name}/board`);
		const columns = page.locator("[data-column]");
		await expect(columns).toHaveCount(5);
		await expect(columns.locator(".column-head")).toHaveText([
			/blocked/,
			/ready/,
			/building/,
			/merging/,
			/done/,
		]);
		const expected: Record<string, number> = {
			done: 1,
			merging: 2,
			building: 3,
			ready: 4,
			blocked: 5,
		};
		for (const [column, n] of Object.entries(expected)) {
			await expect(
				page.locator(`[data-column="${column}"] [data-ticket]`),
			).toHaveText([
				new RegExp(`Ticket ${["", "one", "two", "three", "four", "five"][n]}`),
			]);
			await expect(
				page.locator(`[data-column="${column}"] [data-ticket="${id(n)}"]`),
			).toHaveCount(1);
		}
		for (const column of await columns.all()) {
			expect((await column.boundingBox())?.width).toBeGreaterThanOrEqual(200);
		}
		// Two tickets in one column show in plan order: a sixth ticket joins ticket four in ready.
		s.board(planned(6, "Ticket six"));
		await expect(
			page.locator('[data-column="ready"] [data-ticket]'),
		).toHaveText([/Ticket four/, /Ticket six/], { timeout: 10_000 });

		// A window narrower than five columns: the board scrolls sideways and no column gets narrower than 200 px.
		await page.setViewportSize({ width: 700, height: 900 });
		const board = page.locator("[data-board]");
		const scroll = await board.evaluate((el) => ({
			overflowX: getComputedStyle(el).overflowX,
			scrollWidth: el.scrollWidth,
			clientWidth: el.clientWidth,
		}));
		expect(["auto", "scroll"]).toContain(scroll.overflowX);
		expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
		for (const column of await columns.all()) {
			expect((await column.boundingBox())?.width).toBeGreaterThanOrEqual(199.5);
		}
	} finally {
		await s.stop();
		s.remove();
	}
});
