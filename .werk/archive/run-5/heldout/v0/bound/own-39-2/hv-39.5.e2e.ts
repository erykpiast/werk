import { expect, test } from "@playwright/test";
import { chatLogLines, freePort, makeEnv, startServer } from "./hv-lib.ts";

test("39.5 a send without the token is refused", async ({ page }) => {
	const env = makeEnv();
	const server = await startServer(env, await freePort());
	try {
		await page.goto(server.url);
		await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
		const status = await page.evaluate(async () => {
			const r = await fetch("/chat/send", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ text: "no token" }),
			});
			return r.status;
		});
		expect(status).toBe(403);
		await page.waitForTimeout(1500);
		expect(env.launches()).toHaveLength(0);
		expect(chatLogLines(env.project)).toHaveLength(0);
		await expect(page.locator("#chat-log [data-block]")).toHaveCount(0);
		const snapshot = await (await fetch(`${server.url}/read/chat`)).json();
		expect(snapshot.lines).toEqual([]);
	} finally {
		await server.stop();
	}
});
