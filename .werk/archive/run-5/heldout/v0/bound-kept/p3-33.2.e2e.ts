import { spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { fiveTickets, id } from "./p3-board-lib.ts";
import { boot } from "./p3-lib.ts";

test("a live builder pulses and the pulse stops when the process is killed", async ({
	page,
}) => {
	const builder = spawn("sleep", ["300"], { stdio: "ignore" });
	const s = await boot();
	try {
		s.board(...fiveTickets(), {
			type: "session_started",
			id: id(3),
			pid: builder.pid,
			log: s.sessionLog("s3.jsonl", ""),
		});
		await page.goto(`${s.url}/p/${s.name}/board`);
		const card = page.locator(`[data-ticket="${id(3)}"]`);
		const dot = card.locator("[data-live]");
		await expect(dot).toBeVisible();
		// The dot sits in the top-left corner of the card.
		const c = await card.boundingBox();
		const d = await dot.boundingBox();
		expect(c && d).toBeTruthy();
		if (c && d) {
			expect(d.x - c.x).toBeLessThan(16);
			expect(d.y - c.y).toBeLessThan(16);
		}
		const animation = await dot.evaluate(
			(el) => getComputedStyle(el).animationName,
		);
		expect(animation).not.toBe("none");
		await expect(page.locator("[data-live]")).toHaveCount(1);
		for (const n of [1, 2, 4, 5])
			await expect(
				page.locator(`[data-ticket="${id(n)}"] [data-live]`),
			).toHaveCount(0);

		await page.evaluate(() => {
			(window as unknown as { __kept: boolean }).__kept = true;
		});
		builder.kill("SIGKILL");
		const killed = Date.now();
		await expect(dot).toHaveCount(0, { timeout: 8000 });
		expect(Date.now() - killed).toBeLessThan(8000);
		expect(
			await page.evaluate(
				() => (window as unknown as { __kept?: boolean }).__kept,
			),
		).toBe(true);
	} finally {
		builder.kill("SIGKILL");
		await s.stop();
		s.remove();
	}
});
