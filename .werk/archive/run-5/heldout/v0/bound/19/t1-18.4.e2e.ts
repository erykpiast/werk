import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("18.4 references inside headings, fences and URLs never link", async ({ page }) => {
	const body = ["## About #map-log", "", "```", "map-log", "```", "", "Span `ui-render` and command `run ui-render now` and https://example.com/page#map-log end."].join("\n");
	const s = await site({ proj: [{ id: "map-log", title: "Map log" }, { id: "ui-render", title: "UI render" }, { id: "host", title: "Host", body }] });
	try {
		await page.goto(s.cardUrl("proj", "host"));
		const heading = page.getByRole("heading", { name: /About/ });
		await expect.soft(heading, "the heading is shown").toBeVisible({ timeout: 3000 });
		await expect.soft(heading, "the heading shows #map-log as text").toContainText("#map-log");
		expect.soft(await heading.getByRole("link").count(), "no link in the heading").toBe(0);
		expect.soft(await page.locator("pre").getByRole("link").count(), "no link in the fenced block").toBe(0);
		await expect.soft(page.getByRole("link", { name: "#ui-render", exact: true }), "the code span with only ui-render is a link").toBeVisible({ timeout: 1000 });
		const cmd = page.locator("code", { hasText: "run ui-render now" });
		await expect.soft(cmd, "the command stays code").toBeVisible({ timeout: 1000 });
		expect.soft(await page.getByRole("link", { name: /run ui-render now/ }).count(), "the command has no link").toBe(0);
		expect.soft(await page.getByRole("link", { name: "#map-log" }).count(), "no link for the #map-log fragment anywhere").toBe(0);
	} finally {
		await s.stop();
	}
});
