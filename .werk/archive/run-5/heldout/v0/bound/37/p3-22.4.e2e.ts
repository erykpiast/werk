import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { chatScript, textReply } from "../tests/support/chat-script.ts";
import { boot } from "./p3-lib.ts";

test("a message without the server token starts no turn", async ({ page }) => {
	const s = await boot({
		script: chatScript(textReply("Should not run.")),
		setup: ({ werk }) => {
			werk(
				"add",
				"retry",
				"--title",
				"Checkout retries",
				"--why",
				"Payments fail.",
				"--who",
				"me",
			);
			werk("accept", "retry", "--actor", "you");
		},
	});
	try {
		await page.goto(`${s.url}/p/${s.name}/map/retry`);
		const mapLog = join(s.dir, ".werk", "log.jsonl");
		const before = readFileSync(mapLog, "utf8");
		const r = await fetch(`${s.url}/p/${s.name}/api/chat`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin: "http://evil.example",
			},
			body: JSON.stringify({
				turn: "t1",
				message: "Make it three tries",
				card: "retry",
			}),
		});
		expect(r.status).toBeGreaterThanOrEqual(400);
		expect(r.status).toBeLessThan(500);
		await new Promise((done) => setTimeout(done, 1500));
		const record = `${s.scriptPath}.launches.jsonl`;
		expect(existsSync(record) ? readFileSync(record, "utf8") : "").toBe("");
		const read = (await (
			await fetch(`${s.url}/p/${s.name}/api/chat`)
		).json()) as { lines?: unknown[]; turns?: unknown[] };
		expect(read.lines ?? []).toEqual([]);
		expect(read.turns ?? []).toEqual([]);
		await page.reload();
		const chat = page.getByLabel("Chat");
		await expect(chat.getByText("Make it three tries")).toHaveCount(0);
		expect(readFileSync(mapLog, "utf8")).toBe(before);
		await expect(
			page
				.locator("[data-hero]")
				.getByRole("heading", { name: "Checkout retries" }),
		).toBeVisible();
	} finally {
		await s.stop();
		s.remove();
	}
});
