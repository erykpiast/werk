import { expect, test } from "@playwright/test";
import { moved, planned, site } from "./ws-lib.ts";

test("33.4 a building ticket's drawer shows its session log and drops it when the ticket leaves building", async ({ page }) => {
	const s = await site([]);
	try {
		const times = ["2026-10-29T10:11:12.000Z", "2026-10-29T10:11:13.000Z", "2026-10-29T10:11:14.000Z"];
		const log = s.sessionLog(
			"s3.jsonl",
			[
				{ at: times[0], event: { type: "assistant", message: { content: [{ type: "text", text: "Reading the ticket" }] } } },
				{ at: times[1], event: { type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "a.ts" } }] } } },
				{ at: times[2], overseer: "no event for 60 s" },
			]
				.map((l) => JSON.stringify(l))
				.join("\n"),
		);
		// the process is the test's own, which lives while the test runs
		s.board(planned("app/03", "Builds"), moved("app/03", "building"), { type: "session_started", id: "app/03", pid: process.pid, log });
		await page.goto(s.boardUrl());
		await page.locator('[data-ticket="app/03"]').click();
		const drawer = page.locator("[data-drawer-open]");
		const lines = drawer.locator("[data-log] li");
		await expect(lines, "one line for each event").toHaveCount(3);
		for (const [i, t] of times.entries()) await expect(lines.nth(i), "each line shows its time").toContainText(t);
		const lb = await drawer.locator("[data-log]").boundingBox();
		const bb = await drawer.locator("[data-brief]").boundingBox();
		expect(lb && bb && lb.y < bb.y, "the log is above the brief").toBe(true);
		await page.evaluate(() => {
			(window as unknown as { __loaded: number }).__loaded = 1;
		});
		s.board(moved("app/03", "merging"));
		await expect(page.locator('[data-column="merging"] [data-ticket="app/03"]'), "the card moves without a reload").toBeVisible({ timeout: 8000 });
		await expect(drawer.locator("[data-log]"), "the drawer shows no log").toHaveCount(0);
		expect(await page.evaluate(() => (window as unknown as { __loaded?: number }).__loaded)).toBe(1);
	} finally {
		s.stop();
	}
});
