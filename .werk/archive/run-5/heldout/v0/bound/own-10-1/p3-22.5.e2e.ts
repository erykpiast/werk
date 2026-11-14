import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { chatScript, textReply } from "../tests/support/chat-script.ts";
import { boot, checkoutCopy } from "./p3-lib.ts";

test("a forced full reload in dev mode keeps the composer draft", async ({
	page,
}) => {
	test.setTimeout(120_000);
	// A copy of the werk checkout stands in for it, so the edit of a client file changes nothing in the real one.
	const co = checkoutCopy();
	const s = await boot({
		dev: true,
		entry: co.entry,
		script: chatScript(textReply("Got it.")),
	});
	try {
		await page.goto(`${s.url}/p/${s.name}/map`);
		const box = page.getByLabel("Chat").getByLabel("Message");
		await expect(box).toBeVisible();
		await box.fill("Half a message");
		await page.evaluate(() => {
			(window as unknown as { __kept: boolean }).__kept = true;
		});
		// A client edit that Vite cannot apply in place: the page has to reload.
		const file = join(co.dir, "client", "main.tsx");
		const text = readFileSync(file, "utf8");
		appendFileSync(file, `\n// edited ${Date.now()}\n`);
		expect(readFileSync(file, "utf8")).not.toBe(text);
		await page.waitForFunction(
			() => !(window as unknown as { __kept?: boolean }).__kept,
			undefined,
			{ timeout: 30_000 },
		);
		await expect(box).toBeVisible();
		await expect(box).toHaveValue("Half a message");
		await box.press("Enter");
		await expect(page.getByLabel("Chat").getByText("Got it.")).toBeVisible();
		const record = readFileSync(`${s.scriptPath}.launches.jsonl`, "utf8");
		expect(record).toContain("Half a message");
	} finally {
		await s.stop();
		s.remove();
	}
});
