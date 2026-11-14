import { expect, test } from "@playwright/test";
import { freePort, makeEnv, startServer, storedSession } from "./hv-lib.ts";

test("39.2 the conversation survives a server restart and a page reload", async ({ page }) => {
	const env = makeEnv();
	const port = await freePort();
	let server = await startServer(env, port);
	try {
		await page.goto(server.url);
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("first message");
		await box.press("Enter");
		await expect(page.locator('#chat-log [data-block="text"] strong')).toHaveText("block 1");
		await expect.poll(() => storedSession(env.project)).toBe("hv-session-1");
		await server.stop();
		// Start again without the new-conversation option.
		server = await startServer(env, port);
		await page.goto(server.url);
		await box.fill("second message");
		await box.press("Enter");
		await expect(page.locator('#chat-log [data-block="person"]').last()).toHaveText("second message");
		await expect.poll(() => env.launches().length).toBe(2);
		const second = env.launches()[1]?.args ?? [];
		expect(second[second.indexOf("--resume") + 1]).toBe("hv-session-1");
		await expect(page.locator('#chat-log [data-block="text"]').last()).toContainText("for second message");
		await page.reload();
		const log = page.locator("#chat-log");
		await expect(log.locator('[data-block="person"]')).toHaveText(["first message", "second message"]);
		await expect(log.locator('[data-block="text"]')).toHaveCount(2);
		await expect(log.locator('[data-block="text"]').first()).toContainText("for first message");
		await expect(log.locator('[data-block="text"]').last()).toContainText("for second message");
	} finally {
		await server.stop();
	}
});
