import { expect, test } from "@playwright/test";
import { planned, ticketText } from "./v5-lib.ts";
import { site } from "./v5-site.ts";

const TITLE = "A person can open a ticket and read its full brief";

test("33.3 a ticket drawer shows the brief and a cited card opens on the map", async ({
	page,
}) => {
	const s = await site([
		{ id: "ui-board", title: "The board view", parent: "what" },
	]);
	try {
		s.p.ticketFile(
			"demo",
			"04-open-a-ticket.md",
			ticketText({
				title: TITLE,
				cites: "ui-board",
				build: "The brief of ticket four: show the drawer.",
				checks: "- `make test`",
			}),
		);
		s.p.board(
			planned("demo/01", "Ticket one"),
			planned("demo/02", "Ticket two"),
			planned("demo/03", "Ticket three"),
			planned("demo/04", TITLE),
			planned("demo/05", "Ticket five"),
		);
		await page.goto(`${s.url}/p/${s.p.name}/`);
		await page.getByRole("button", { name: "Board" }).click();
		const ready = page.locator('[data-column="ready"] .column-body');
		const before = (await ready.boundingBox())?.height ?? 0;
		await page.locator('[data-ticket="demo/04"]').click();
		const drawer = page.locator("[data-drawer-open]");
		await expect(drawer, "a drawer opens").toBeVisible();
		const boardBox = await page.locator("[data-board]").boundingBox();
		const drawerBox = await drawer.boundingBox();
		expect(
			boardBox && drawerBox && drawerBox.y >= boardBox.y + boardBox.height - 1,
			"the drawer opens under the board",
		).toBeTruthy();
		await expect(drawer.locator("[data-drawer-id]")).toHaveText("demo/04");
		await expect(
			drawer.locator("[data-drawer-title]"),
			"the full title",
		).toHaveText(TITLE);
		const brief = drawer.locator("[data-brief]");
		await expect(brief, "the brief in the main column").toContainText(
			"The brief of ticket four",
		);
		const side = drawer.locator("[data-sidebar]");
		await expect(
			side.locator("[data-cites] a", { hasText: "ui-board" }),
			"the sidebar lists the cited card",
		).toBeVisible();
		await expect(
			side.getByRole("heading", { name: /blockers/i }),
		).toBeVisible();
		await expect(side.locator("[data-blockers]")).toBeAttached();
		await expect(side.getByRole("heading", { name: /retries/i })).toBeVisible();
		await expect(side.locator("[data-retries]")).toBeVisible();
		await expect(side.getByRole("heading", { name: /checks/i })).toBeVisible();
		await expect(side.locator("[data-checks]")).toContainText("make test");
		const mb = await brief.boundingBox();
		const sb = await side.boundingBox();
		expect(
			mb && sb && mb.x < sb.x,
			"the brief is in the main column and the sidebar is beside it",
		).toBeTruthy();
		// each column of the board now shows at most two cards and scrolls
		const after = (await ready.boundingBox())?.height ?? 0;
		expect(after, "the column is shorter with the drawer open").toBeLessThan(
			before,
		);
		for (const column of await page
			.locator("[data-column] .column-body")
			.all()) {
			const box = await column.boundingBox();
			const cards = await column.locator("[data-ticket]").all();
			let visible = 0;
			for (const c of cards) {
				const cb = await c.boundingBox();
				if (
					box &&
					cb &&
					cb.y >= box.y - 1 &&
					cb.y + cb.height <= box.y + box.height + 1
				)
					visible++;
			}
			expect(visible, "at most two cards show in a column").toBeLessThanOrEqual(
				2,
			);
		}
		expect(
			await ready.evaluate((el) => el.scrollHeight > el.clientHeight),
			"the column scrolls",
		).toBe(true);
		await side.locator("[data-cites] a", { hasText: "ui-board" }).click();
		await expect(
			page,
			"the address bar shows the map address of that card",
		).toHaveURL(`${s.url}/p/${s.p.name}/map/ui-board`);
		await expect(
			page
				.locator("[data-hero]")
				.getByRole("heading", { name: "The board view" }),
			"the map opens with the card open",
		).toBeVisible();
	} finally {
		s.stop();
	}
});
