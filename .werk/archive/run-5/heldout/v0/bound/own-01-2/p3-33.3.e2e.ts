import { expect, test } from "@playwright/test";
import { id, planned } from "./p3-board-lib.ts";
import { boot, ticketText } from "./p3-lib.ts";

test("a ticket drawer shows the brief and a cited card opens on the map", async ({
	page,
}) => {
	const s = await boot({
		setup: ({ werk }) => {
			werk(
				"add",
				"ui-board",
				"--title",
				"The board view",
				"--why",
				"People see the pipeline.",
				"--who",
				"me",
			);
			werk("accept", "ui-board", "--actor", "you");
		},
	});
	try {
		s.ticketFile(
			"v0",
			"04-board-drawer.md",
			ticketText({
				title: "Ticket four",
				cites: "ui-board",
				build: "Show the drawer under the board.",
				checks: "- `make test`",
			}),
		);
		s.board(
			planned(1, "Ticket one"),
			planned(4, "Ticket four", { blockers: [id(1)] }),
			planned(5, "Ticket five"),
			planned(6, "Ticket six"),
			planned(7, "Ticket seven"),
		);
		await page.goto(`${s.url}/p/${s.name}/map`);
		await page.getByRole("button", { name: "Board" }).click();
		const open =
			(await page.locator('[data-column="ready"] .column-body').boundingBox())
				?.height ?? 0;
		await page.locator(`[data-ticket="${id(4)}"]`).click();
		const drawer = page.locator("[data-drawer-open]");
		await expect(drawer).toBeVisible();
		// The drawer sits under the board.
		const boardBox = await page.locator("[data-board]").boundingBox();
		const drawerBox = await drawer.boundingBox();
		expect(
			(drawerBox?.y ?? 0) >= (boardBox?.y ?? 0) + (boardBox?.height ?? 0) - 1,
		).toBe(true);
		await expect(drawer.locator("[data-drawer-id]")).toHaveText(id(4));
		await expect(drawer.locator("[data-drawer-title]")).toHaveText(
			"Ticket four",
		);
		await expect(drawer.locator("[data-brief]")).toContainText(
			"Show the drawer under the board.",
		);
		const side = drawer.locator("[data-sidebar-body]");
		await expect(
			side.locator('[data-cites] a[data-card="ui-board"]'),
		).toBeVisible();
		await expect(side.locator("[data-blockers]")).toContainText(id(1));
		await expect(side.locator("[data-retries]")).toBeVisible();
		await expect(side.locator("[data-checks]")).toContainText("make test");
		// Each column holds at most two cards and scrolls.
		const column = page.locator('[data-column="ready"] .column-body');
		const shrunk = (await column.boundingBox())?.height ?? 0;
		const card =
			(await page.locator(`[data-ticket="${id(4)}"]`).boundingBox())?.height ??
			0;
		expect(shrunk).toBeLessThan(open);
		expect(shrunk).toBeLessThanOrEqual(2 * card + 16);
		expect(
			await column.evaluate((el) => el.scrollHeight > el.clientHeight),
		).toBe(true);

		await side.locator('[data-cites] a[data-card="ui-board"]').click();
		await expect(page).toHaveURL(`${s.url}/p/${s.name}/map/ui-board`);
		await expect(
			page
				.locator("[data-hero]")
				.getByRole("heading", { name: "The board view" }),
		).toBeVisible();
	} finally {
		await s.stop();
		s.remove();
	}
});
