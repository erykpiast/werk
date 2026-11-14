import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { chatScript, textReply } from "../tests/support/chat-script.ts";
import { boot } from "./p3-lib.ts";

test("after a server restart the next message resumes the stored session", async ({
	page,
}) => {
	test.setTimeout(60_000);
	const s = await boot({ script: chatScript(textReply("Kept reply.")) });
	try {
		await page.goto(`${s.url}/p/${s.name}/map`);
		const chat = page.getByLabel("Chat");
		await chat.getByLabel("Message").fill("Hello there");
		await chat.getByLabel("Message").press("Enter");
		await expect(chat.getByText("0.9s · $0.01")).toBeVisible();

		await s.stop();
		await s.start();
		await page.goto(`${s.url}/p/${s.name}/map`);
		await expect(chat.getByText("Hello there")).toBeVisible();
		await chat.getByLabel("Message").fill("Continue");
		await chat.getByLabel("Message").press("Enter");
		await expect(chat.getByText("Continue", { exact: true })).toBeVisible();
		// The new agent plays the first reply of the script again: a second copy is the reply to "Continue".
		await expect(chat.getByText("Kept reply.")).toHaveCount(2, {
			timeout: 20_000,
		});
		await expect(chat.getByText("Hello there")).toBeVisible();

		const launches = readFileSync(`${s.scriptPath}.launches.jsonl`, "utf8")
			.split("\n")
			.filter(Boolean)
			.map((l) => JSON.parse(l) as { kind: string; args?: string[] })
			.filter((r) => r.kind === "launch");
		expect(launches.length).toBe(2);
		const args = launches[1]?.args ?? [];
		expect(args).toContain("--resume");
		expect(args[args.indexOf("--resume") + 1]).toBe("sess-1");
	} finally {
		await s.stop();
		s.remove();
	}
});
