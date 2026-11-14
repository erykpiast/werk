import { expect, test } from "@playwright/test";
import { freePort, makeEnv, startServer, storedSession } from "./hv-lib.ts";

test("39.4 any other early error keeps the stored session id", async ({ page }) => {
	const error = "Error: the account is out of credit\nsecond line of the error";
	const env = makeEnv([{}, { crashOnMessage: error }]);
	const port = await freePort();
	let server = await startServer(env, port);
	try {
		await page.goto(server.url);
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("setup message");
		await box.press("Enter");
		await expect(page.locator('#chat-log [data-block="text"] strong')).toHaveText("block 1");
		await expect.poll(() => storedSession(env.project)).toBe("hv-session-1");
		await server.stop();
		server = await startServer(env, port);
		await page.goto(server.url);
		await box.fill("Are you there?");
		await box.press("Enter");
		const pane = page.locator("#dead-agent-line");
		await expect(pane).toContainText("second line of the error", { timeout: 60_000 });
		await expect(pane).toContainText("Error: the account is out of credit");
		expect(storedSession(env.project)).toBe("hv-session-1");
		expect(env.launches()).toHaveLength(2);
		await expect(page.locator("#chat-log, #dead-agent-line, #chat-header-row").first()).toBeVisible();
		await expect(page.getByText("Your message was not delivered. Send it again.")).toBeVisible({ timeout: 5000 });
	} finally {
		await server.stop();
	}
});
