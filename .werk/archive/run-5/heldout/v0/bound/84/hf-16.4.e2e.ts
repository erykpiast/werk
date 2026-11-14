// 16.4: a write made while the server was down shows after the server restarts.
import { expect, test } from "@playwright/test";
import { serve } from "./hf-lib.ts";
import { site } from "./hf-site.ts";

test("16.4 offline write", async ({ page }) => {
	const a = await site([{ id: "first" }], "alpha");
	let s2: Awaited<ReturnType<typeof serve>> | undefined;
	try {
		await page.goto(a.url);
		await expect(page.getByText("Title of first").first()).toBeVisible({ timeout: 5000 });
		const port = a.s.port;
		a.stop();
		await new Promise((r) => setTimeout(r, 500));
		expect(a.p.werk("add", "offline", "--title", "Added offline").code).toBe(0);
		// The server starts again on the same port, so the open tab reconnects to it.
		s2 = await serve(a.p.dir, a.p.env, {}, port);
		await expect(page.getByText("Added offline").first()).toBeVisible({ timeout: 15000 });
		let reads = 0;
		page.on("request", () => reads++);
		await page.waitForTimeout(1500);
		expect(reads).toBe(0);
	} finally {
		a.stop();
		s2?.stop();
	}
});
