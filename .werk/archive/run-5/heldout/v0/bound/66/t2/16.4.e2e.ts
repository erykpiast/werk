import { expect, test } from "@playwright/test";
import { newHome, Proj, serve } from "./lib-F.ts";

test("a write made while the server was down shows after the server restarts", async ({ page }) => {
	const home = newHome();
	const a = new Proj(home, "alpha");
	a.card({ id: "first", title: "First" });
	const s = await serve(a);
	let s2: Awaited<ReturnType<typeof serve>> | undefined;
	try {
		await page.goto(a.mapUrl(s.url));
		await expect(page.getByText("First").first()).toBeVisible();
		await s.stop();
		a.card({ id: "offline", title: "Added offline" });
		const port = new URL(s.url).port;
		s2 = await serve(a, port);
		await expect(page.getByText("Added offline").first()).toBeVisible({ timeout: 30000 });
		const html = await page.content();
		await page.waitForTimeout(1000);
		expect(await page.content()).toBe(html);
	} finally {
		await s.stop();
		await s2?.stop();
	}
});
