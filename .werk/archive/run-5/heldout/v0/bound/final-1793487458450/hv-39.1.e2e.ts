import { expect, test } from "@playwright/test";
import { chatLogLines, freePort, makeEnv, startServer } from "./hv-lib.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./hv-lib.ts";

const DEFAULT_ALLOW = /export const DEFAULT_ALLOW = "([^"]+)"/.exec(readFileSync(join(ROOT, "server/chat/chat.ts"), "utf8"))?.[1] ?? "";

test("39.1 the reply streams as Markdown and the chat log keeps only finished lines", async ({ page }) => {
	const env = makeEnv([{ slow: true }]);
	const server = await startServer(env, await freePort());
	try {
		await page.goto(server.url);
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("Hello");
		await box.press("Enter");
		const log = page.locator("#chat-log");
		const header = page.getByRole("status", { name: "Turn state" });
		// While the agent works: streamed text, pulse, state, seconds, tokens.
		await expect(log.locator('[data-block="text"]')).toContainText("Streamed one");
		await expect(log.locator('[data-block="text"] strong')).toHaveCount(0);
		await expect(header).toHaveText(/^(writing|thinking) · \d+s · [1-9]\d* tokens$/);
		await expect(header.locator("[data-pulse]")).toHaveAttribute("data-pulse", "on");
		// The finished Markdown replaces the streamed text.
		await expect(log.locator('[data-block="text"] strong')).toHaveText("block 1");
		await expect(log.locator('[data-block="text"]')).toHaveCount(1);
		await expect(log).not.toContainText("Streamed one");
		await expect(header).toHaveText(/^done in 6\.2s · \$0\.03 · \d+ tokens$/);
		// How the agent was started.
		const [launch] = env.launches();
		expect(env.launches()).toHaveLength(1);
		const args = launch?.args ?? [];
		expect(launch?.role).toBe("chat");
		expect(args[args.indexOf("--permission-mode") + 1]).toBe("auto");
		expect(DEFAULT_ALLOW).not.toBe("");
		expect(args[args.indexOf("--allowedTools") + 1]).toBe(DEFAULT_ALLOW);
		expect(args).not.toContain("--resume");
		const appended = args[args.indexOf("--append-system-prompt") + 1] ?? "";
		expect(appended).toContain("Working with the decision map");
		// The chat log.
		const lines = chatLogLines(env.project);
		expect(lines.map((l) => `${l.speaker}:${l.kind}`)).toEqual(["person:spoken", "agent:spoken"]);
		expect(lines[0]?.text).toBe("Hello");
		expect(lines[1]?.text).toBe("Finished **block 1** for Hello");
		expect(lines.some((l) => l.text.includes("Streamed"))).toBe(false);
	} finally {
		await server.stop();
	}
});
