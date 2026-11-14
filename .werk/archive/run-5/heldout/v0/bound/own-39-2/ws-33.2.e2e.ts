import { type ChildProcess, spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { moved, planned, site } from "./ws-lib.ts";

test("33.2 a live builder pulses and the pulse stops when the process is killed", async ({ page }) => {
	const s = await site([]);
	const builder: ChildProcess = spawn("sleep", ["300"], { stdio: "ignore" });
	try {
		s.board(
			planned("app/01", "One"),
			planned("app/02", "Two"),
			planned("app/03", "Runs"),
			moved("app/03", "building"),
			{ type: "session_started", id: "app/03", pid: builder.pid, log: s.sessionLog("s3.jsonl", "") },
			planned("app/04", "Four"),
		);
		await page.goto(s.boardUrl());
		const dot = page.locator('[data-ticket="app/03"] [data-live]');
		await expect(dot, "the live dot shows on ticket 3").toBeVisible();
		const pulse = await dot.evaluate((el) => {
			const css = getComputedStyle(el);
			return { name: css.animationName, count: css.animationIterationCount, pos: css.position, left: css.left, top: css.top };
		});
		expect(pulse.name, "the dot pulses").not.toBe("none");
		expect(pulse.count).toBe("infinite");
		expect(pulse.pos).toBe("absolute");
		const box = await page.locator('[data-ticket="app/03"]').boundingBox();
		const dbox = await dot.boundingBox();
		expect(dbox && box && dbox.x - box.x < 20 && dbox.y - box.y < 20, "the dot sits in the top-left corner").toBe(true);
		await expect(page.locator("[data-live]"), "no dot on any other ticket").toHaveCount(1);
		await page.evaluate(() => {
			(window as unknown as { __loaded: number }).__loaded = 1;
		});
		const exited = new Promise((r) => builder.once("exit", r));
		process.kill(builder.pid as number, "SIGKILL");
		await exited;
		await expect(dot, "the dot stops within a few seconds").toHaveCount(0, { timeout: 8000 });
		expect(await page.evaluate(() => (window as unknown as { __loaded?: number }).__loaded), "no reload").toBe(1);
	} finally {
		builder.kill("SIGKILL");
		s.stop();
	}
});
