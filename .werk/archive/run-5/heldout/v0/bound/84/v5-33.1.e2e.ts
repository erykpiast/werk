import { expect, test } from "@playwright/test";
import { moved, planned } from "./v5-lib.ts";
import { site } from "./v5-site.ts";

test("33.1 the Board tab shows five columns with the tickets in plan order", async ({
	page,
}) => {
	const s = await site();
	try {
		// five planned tickets 1 to 5: 1 done, 2 merging, 3 building, 4 ready, 5 blocked; a sixth ready ticket shows the plan order inside one column
		s.p.board(
			planned("demo/01", "Ticket one"),
			planned("demo/02", "Ticket two"),
			planned("demo/03", "Ticket three"),
			planned("demo/04", "Ticket four"),
			planned("demo/05", "Ticket five", {
				column: "blocked",
				reason: "waits for ticket four",
			}),
			planned("demo/06", "Ticket six"),
			moved("demo/01", "building"),
			moved("demo/01", "merging"),
			moved("demo/01", "done"),
			moved("demo/02", "building"),
			moved("demo/02", "merging"),
			moved("demo/03", "building"),
		);
		await page.goto(`${s.url}/p/${s.p.name}/`);
		await page.getByRole("button", { name: "Board" }).click();
		await expect(
			page,
			"the address bar shows a board address under the project",
		).toHaveURL(`${s.url}/p/${s.p.name}/board`);
		const columns = page.locator("[data-column]");
		await expect(columns).toHaveCount(5);
		await expect(columns.locator(".column-head")).toHaveText([
			/blocked/,
			/ready/,
			/building/,
			/merging/,
			/done/,
		]);
		const inColumn = (c: string) =>
			page.locator(`[data-column="${c}"] [data-ticket]`);
		await expect(inColumn("blocked")).toHaveText([/Ticket five/]);
		await expect(
			inColumn("ready"),
			"two tickets in the same column show in plan order",
		).toHaveText([/Ticket four/, /Ticket six/]);
		await expect(inColumn("building")).toHaveText([/Ticket three/]);
		await expect(inColumn("merging")).toHaveText([/Ticket two/]);
		await expect(inColumn("done")).toHaveText([/Ticket one/]);
		for (const column of await columns.all()) {
			expect(
				(await column.boundingBox())?.width,
				"each column is at least 200 pixels wide",
			).toBeGreaterThanOrEqual(200);
		}
		// a window narrower than five columns: the board scrolls sideways and no column gets narrower than 200 pixels
		await page.setViewportSize({ width: 700, height: 800 });
		const board = page.locator("[data-board]");
		await expect
			.poll(
				async () => board.evaluate((el) => el.scrollWidth > el.clientWidth),
				"the board scrolls sideways",
			)
			.toBe(true);
		expect(
			await board.evaluate((el) => getComputedStyle(el).overflowX),
		).toMatch(/auto|scroll/);
		for (const column of await columns.all()) {
			expect(
				(await column.boundingBox())?.width,
				"no column is narrower than 200 pixels",
			).toBeGreaterThanOrEqual(199.5);
		}
	} finally {
		s.stop();
	}
});
