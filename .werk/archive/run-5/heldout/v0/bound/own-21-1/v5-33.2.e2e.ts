import { type ChildProcess, spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { moved, planned } from "./v5-lib.ts";
import { site } from "./v5-site.ts";

test("33.2 a live builder pulses and the pulse stops when the process is killed", async ({
	page,
}) => {
	const s = await site();
	let builder: ChildProcess | undefined;
	try {
		builder = spawn("sleep", ["300"], { stdio: "ignore" });
		s.p.board(
			planned("demo/03", "Ticket three"),
			planned("demo/04", "Ticket four"),
			moved("demo/03", "building"),
			{
				type: "session_started",
				id: "demo/03",
				pid: builder.pid,
				log: s.p.sessionLog("s3.jsonl", ""),
			},
		);
		await page.goto(`${s.url}/p/${s.p.name}/board`);
		const card = page.locator('[data-ticket="demo/03"]');
		const dot = card.locator("[data-live]");
		await expect(dot, "the card of ticket 3 shows a live dot").toBeVisible();
		const cb = await card.boundingBox();
		const db = await dot.boundingBox();
		expect(
			cb && db && db.x - cb.x < 20 && db.y - cb.y < 20,
			"the live dot sits in the top-left corner",
		).toBeTruthy();
		const anim = await dot.evaluate((el) => {
			const css = getComputedStyle(el);
			return {
				name: css.animationName,
				state: css.animationPlayState,
				count: css.animationIterationCount,
			};
		});
		expect(anim.name, "the live dot pulses").not.toBe("none");
		expect(anim.state).toBe("running");
		expect(anim.count).toBe("infinite");
		await expect(
			page.locator("[data-live]"),
			"no live dot on any other ticket",
		).toHaveCount(1);
		// the person kills the process from a terminal; the page is not reloaded
		await page.evaluate(() => {
			(window as unknown as { __kept: boolean }).__kept = true;
		});
		process.kill(builder.pid as number, "SIGKILL");
		await expect(dot, "the live dot stops within a few seconds").toHaveCount(
			0,
			{ timeout: 8000 },
		);
		expect(
			await page.evaluate(
				() => (window as unknown as { __kept?: boolean }).__kept,
			),
			"the page did not reload",
		).toBe(true);
	} finally {
		try {
			builder?.kill("SIGKILL");
		} catch {}
		s.stop();
	}
});
