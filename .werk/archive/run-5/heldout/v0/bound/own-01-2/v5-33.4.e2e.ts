import { type ChildProcess, spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { moved, planned, ticketText } from "./v5-lib.ts";
import { site } from "./v5-site.ts";

test("33.4 a building ticket's drawer shows its session log and drops it when the ticket leaves building", async ({
	page,
}) => {
	const s = await site();
	let builder: ChildProcess | undefined;
	try {
		builder = spawn("sleep", ["300"], { stdio: "ignore" });
		const events = [
			{
				at: "2026-10-29T10:11:12.000Z",
				event: {
					type: "assistant",
					message: { content: [{ type: "text", text: "Reading the ticket" }] },
				},
			},
			{
				at: "2026-10-29T10:11:13.000Z",
				event: {
					type: "assistant",
					message: {
						content: [
							{ type: "tool_use", name: "Read", input: { file_path: "a.ts" } },
						],
					},
				},
			},
			{
				at: "2026-10-29T10:11:14.000Z",
				event: {
					type: "user",
					message: { content: [{ type: "tool_result", content: "ok" }] },
				},
			},
			{ at: "2026-10-29T10:11:15.000Z", overseer: "no event for 60 s" },
		];
		const log = s.p.sessionLog(
			"s3.jsonl",
			events.map((e) => JSON.stringify(e)).join("\n"),
		);
		s.p.ticketFile(
			"demo",
			"03-builds.md",
			ticketText({ title: "Builds", build: "The brief of ticket three." }),
		);
		s.p.board(
			planned("demo/03", "Ticket three"),
			moved("demo/03", "building"),
			{ type: "session_started", id: "demo/03", pid: builder.pid, log },
		);
		await page.goto(`${s.url}/p/${s.p.name}/board`);
		await page.locator('[data-ticket="demo/03"]').click();
		const lines = page.locator("[data-log] li");
		await expect(
			lines,
			"one summarised line for each event of the session log",
		).toHaveCount(events.length);
		for (const [i, e] of events.entries()) {
			await expect(
				lines.nth(i),
				"each line shows the time of its event",
			).toContainText(e.at);
		}
		await expect(lines.first()).toContainText("Reading the ticket");
		const logBox = await page.locator("[data-log]").boundingBox();
		const briefBox = await page.locator("[data-brief]").boundingBox();
		expect(
			logBox && briefBox && logBox.y + logBox.height <= briefBox.y + 1,
			"the log is above the brief",
		).toBeTruthy();
		await expect(page.locator("[data-brief]")).toContainText(
			"The brief of ticket three",
		);
		// the board log records that ticket 3 moves to merging
		s.p.board(moved("demo/03", "merging"));
		await expect(
			page.locator('[data-column="merging"] [data-ticket="demo/03"]'),
			"the card moves to merging without a reload",
		).toBeVisible({ timeout: 8000 });
		await expect(
			page.locator("[data-log]"),
			"the drawer shows no log",
		).toHaveCount(0);
		await expect(page.locator("[data-drawer-open]")).toBeVisible();
	} finally {
		try {
			builder?.kill("SIGKILL");
		} catch {}
		s.stop();
	}
});
