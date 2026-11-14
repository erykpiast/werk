import { expect, test } from "@playwright/test";
import { project, removeAll, repoCopy, serve } from "./hd21-lib.ts";
import { dirname } from "node:path";

export async function box(page: import("@playwright/test").Page, selector: string) {
	const b = await page.locator(selector).boundingBox();
	if (b === null) throw new Error(`${selector} has no box`);
	return b;
}

test("21.1 the server address shows the two panes", async ({ page }) => {
	const app = repoCopy();
	const dir = project();
	// Dev mode styles the page from source, so the test needs no build.
	const s = await serve(app, dir, true);
	try {
		await page.goto(s.url);
		const map = await box(page, "#map-pane");
		const chat = await box(page, "#chat-pane");
		expect(map.x + map.width, "left pane ends where the right pane starts").toBeLessThanOrEqual(chat.x + 1);
		expect(Math.abs(map.y - chat.y), "side by side").toBeLessThanOrEqual(2);
		const r1 = await box(page, "#header-row-1");
		const r2 = await box(page, "#header-row-2");
		const view = await box(page, "#view-slot");
		expect(r1.y + r1.height, "row 1 above row 2").toBeLessThanOrEqual(r2.y + 1);
		expect(r2.y + r2.height, "row 2 above the view slot").toBeLessThanOrEqual(view.y + 1);
		for (const b of [r1, r2, view]) expect(b.x + b.width).toBeLessThanOrEqual(chat.x + 1);
		const log = await box(page, "#chat-log");
		const row = await box(page, "#chat-header-row");
		const comp = await box(page, "#composer");
		expect(log.y + log.height, "log above the header row").toBeLessThanOrEqual(row.y + 1);
		expect(Math.abs(row.y + row.height - comp.y), "header row directly above the composer").toBeLessThanOrEqual(1);
		expect(await page.locator("#chat-header-row").evaluate((e) => getComputedStyle(e).borderTopWidth)).not.toBe("0px");
		await expect(page.locator("#chat-log")).toHaveText("");
		for (const id of ["#background-line", "#dead-agent-line", "#open-questions"]) {
			await expect(page.locator(id), `${id} exists`).toBeAttached();
			const b = await box(page, id);
			expect(b.y, `${id} below the log`).toBeGreaterThanOrEqual(log.y + log.height - 1);
			expect(b.y + b.height, `${id} above the header row`).toBeLessThanOrEqual(row.y + 1);
		}
		await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
	} finally {
		s.stop();
		removeAll(app, dirname(dir));
	}
});
