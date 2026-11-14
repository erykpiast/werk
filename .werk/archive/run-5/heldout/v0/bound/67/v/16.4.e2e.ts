import { expect, test } from "@playwright/test";
import { card, serve } from "./lib-g7.ts";

test("16.4 a write made while the server was down shows after the server restarts", async ({ page }) => {
	const s = await serve();
	let s2: Awaited<ReturnType<typeof serve>> | undefined;
	try {
		card(s.p, "first", "First");
		await page.goto(s.url);
		await expect(page.getByText("First").first()).toBeVisible({ timeout: 5000 });
		s.stop();
		await new Promise((r) => setTimeout(r, 500));
		card(s.p, "offline", "Added offline");
		s2 = await serve(s.p, Number(new URL(s.base).port));
		// The open tab reconnects to the old port, so the new server must take it; a user restarts on the same port.
		await expect(page.getByText("Added offline").first()).toBeVisible({ timeout: 15000 });
	} finally {
		s.stop();
		s2?.stop();
	}
});
