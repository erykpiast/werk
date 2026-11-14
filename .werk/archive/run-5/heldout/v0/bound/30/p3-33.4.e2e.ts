import { spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { fiveTickets, id, moved } from "./p3-board-lib.ts";
import { boot, ticketText } from "./p3-lib.ts";

test("a building ticket's drawer shows its session log and drops it when the ticket leaves building", async ({
	page,
}) => {
	const builder = spawn("sleep", ["300"], { stdio: "ignore" });
	const s = await boot();
	try {
		const events = [
			{
				at: "2026-10-29T10:11:12.000Z",
				event: { type: "system", subtype: "init" },
			},
			{
				at: "2026-10-29T10:11:13.000Z",
				event: {
					type: "assistant",
					message: { content: [{ type: "text", text: "Reading the ticket" }] },
				},
			},
			{
				at: "2026-10-29T10:11:14.000Z",
				event: {
					type: "assistant",
					message: {
						content: [
							{ type: "tool_use", name: "Read", input: { path: "f.txt" } },
						],
					},
				},
			},
			{ at: "2026-10-29T10:11:15.000Z", overseer: "no event for 60 s" },
		];
		const log = s.sessionLog(
			"s3.jsonl",
			events.map((e) => JSON.stringify(e)).join("\n"),
		);
		s.ticketFile(
			"v0",
			"03-building.md",
			ticketText({ title: "Ticket three", build: "Build the thing." }),
		);
		s.board(...fiveTickets(), {
			type: "session_started",
			id: id(3),
			pid: builder.pid,
			log,
		});
		await page.goto(`${s.url}/p/${s.name}/board`);
		await page.locator(`[data-ticket="${id(3)}"]`).click();
		const lines = page.locator("[data-drawer-open] [data-log] li");
		await expect(lines).toHaveCount(events.length);
		for (let i = 0; i < events.length; i++)
			await expect(lines.nth(i)).toContainText(
				(events[i] as { at: string }).at,
			);
		await expect(lines.nth(1)).toContainText("Reading the ticket");
		await expect(lines.nth(2)).toContainText("Read");
		await expect(lines.nth(3)).toContainText("no event for 60 s");
		// The log sits above the brief.
		const logBox = await page.locator("[data-log]").boundingBox();
		const briefBox = await page.locator("[data-brief]").boundingBox();
		expect((logBox?.y ?? 0) + (logBox?.height ?? 0)).toBeLessThanOrEqual(
			(briefBox?.y ?? 0) + 1,
		);

		s.board(moved(3, "merging"));
		await expect(
			page
				.locator('[data-column="merging"]')
				.locator(`[data-ticket="${id(3)}"]`),
		).toBeVisible({ timeout: 10_000 });
		await expect(page.locator("[data-drawer-open] [data-log]")).toHaveCount(0);
	} finally {
		builder.kill("SIGKILL");
		await s.stop();
		s.remove();
	}
});
