import { expect, test } from "@playwright/test";
import { freePort, makeEnv, startServer, storedSession } from "./hv-lib.ts";

test("39.3 a no-such-session error starts a new session and sends the message again", async ({ page }) => {
	// Launch 1 names a session. Launch 2 resumes it and exits with the no-such-session error. Launch 3 is the new agent.
	const env = makeEnv([
		{},
		{ crashOnMessage: "No conversation found with session ID: hv-session-1" },
	]);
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
		await expect(page.locator('#chat-log [data-block="text"]').last()).toContainText("for Are you there?", { timeout: 60_000 });
		const launches = env.launches();
		expect(launches).toHaveLength(3);
		expect(launches[1]?.args).toContain("--resume");
		expect(launches[2]?.args).not.toContain("--resume");
		// The new agent got the message, and the stored id is the new session, not the old one.
		const sent = env.records().filter((r) => r.kind === "message" && r.number === 3);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.line).toContain("Are you there?");
		await expect.poll(() => storedSession(env.project)).toBe("hv-session-3");
		await expect(page.locator("#dead-agent-line")).toBeEmpty();
	} finally {
		await server.stop();
	}
});
