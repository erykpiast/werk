import { expect, test } from "@playwright/test";
import { serveProjects, startServe } from "./bb-F-e2e-lib.ts";

test("16.4 a write made while the server was down shows after the server restarts", async ({ page }) => {
	const h = await serveProjects([{ name: "alpha", cards: [{ id: "first", title: "First" }] }]);
	let s2: Awaited<ReturnType<typeof startServe>> | undefined;
	try {
		const port = h.s.port;
		await page.goto(h.base("alpha"));
		await expect(page.getByText("First", { exact: true }).first()).toBeVisible({ timeout: 5000 });
		h.s.stop();
		await h.s.wait();
		const r = h.werk("alpha", "add", "offline", "--title", "Added offline");
		expect(r.code).toBe(0);
		s2 = await startServe(h.dirs.alpha as string, h.home, port);
		await expect(page.getByText("Added offline").first()).toBeVisible({ timeout: 15000 });
		const html = await page.content();
		await page.waitForTimeout(1500);
		expect(await page.content()).toBe(html);
	} finally {
		h.s.stop();
		s2?.stop();
	}
});
