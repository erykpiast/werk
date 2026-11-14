import { expect, test } from "@playwright/test";
import { moved, planned, site, ticketText } from "./ws-lib.ts";

const TITLE = "Ticket four with a title that is complete";

test("33.3 a ticket drawer shows the brief and a cited card opens on the map", async ({ page }) => {
	const s = await site([{ id: "ui-board", title: "The board view" }]);
	try {
		s.ticketFile("app", "04-four.md", ticketText({ title: TITLE, cites: "ui-board", build: "Build ticket four with care.", checks: "- `make test`" }));
		s.board(
			planned("app/01", "One"),
			moved("app/01", "building"),
			moved("app/01", "merging"),
			moved("app/01", "done"),
			planned("app/04", TITLE, { blockers: ["app/01"] }),
			planned("app/05", "Five"),
			planned("app/06", "Six"),
			planned("app/07", "Seven"),
		);
		await page.goto(s.boardUrl());
		const col = page.locator('[data-column="ready"] .column-body');
		const open = (await col.boundingBox())?.height ?? 0;
		await page.locator('[data-ticket="app/04"]').click();
		const drawer = page.locator("[data-drawer-open]");
		await expect(drawer, "a drawer opens").toBeVisible();
		const bb = await page.locator("[data-board]").boundingBox();
		const db = await drawer.boundingBox();
		expect(bb && db && db.y >= bb.y + bb.height - 1, "the drawer is under the board").toBe(true);
		await expect(drawer.locator("[data-drawer-id]")).toHaveText("app/04");
		await expect(drawer.locator("[data-drawer-title]")).toHaveText(TITLE);
		await expect(drawer.locator("[data-brief]")).toContainText("Build ticket four with care.");
		const side = drawer.locator("[data-sidebar-body]");
		await expect(side.locator('[data-cites] a[data-card="ui-board"]')).toBeVisible();
		await expect(side.locator("[data-blockers]")).toContainText("app/01");
		await expect(side.locator("[data-retries]")).toBeVisible();
		await expect(side.locator("[data-checks]")).toContainText("make test");
		// at most two cards per column, which scrolls
		const shrunk = (await col.boundingBox())?.height ?? 0;
		expect(shrunk).toBeLessThan(open);
		const card = (await page.locator('[data-ticket="app/04"]').boundingBox())?.height ?? 0;
		expect(shrunk, "a column holds at most two cards").toBeLessThan(card * 3);
		expect(await col.evaluate((el) => el.scrollHeight > el.clientHeight), "the column scrolls").toBe(true);
		await side.locator('[data-cites] a[data-card="ui-board"]').click();
		await expect(page).toHaveURL(`${s.url}/p/proj/map/ui-board`);
		await expect(page.locator("[data-hero]")).toContainText("The board view");
	} finally {
		s.stop();
	}
});
