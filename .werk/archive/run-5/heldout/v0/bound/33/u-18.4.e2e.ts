import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("18.4 references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "map-log", { title: "Map log" });
		s.card("proj", "ui-render", { title: "Ui render" });
		const body = [
			"## About #map-log",
			"",
			"```",
			"map-log",
			"```",
			"",
			"Only `ui-render` here and the command `run ui-render now` and the address https://example.com/page#map-log end.",
		].join("\n");
		s.card("proj", "host", { title: "Host", body });
		await page.goto(`${s.url}/p/proj/map/host`);
		const b = page.locator(".body");
		await expect(b).toBeVisible();
		const heading = b.locator("h2");
		await expect.soft(heading, "heading text").toHaveText("About #map-log");
		expect.soft(await heading.locator("a").count(), "no link in the heading").toBe(0);
		const fence = b.locator("pre");
		expect.soft(await fence.innerText(), "fence text").toBe("map-log");
		expect.soft(await fence.locator("a").count(), "no link in the fence").toBe(0);
		const only = b.locator("a[data-card='ui-render']");
		await expect.soft(only, "one link for the code span with only ui-render").toHaveCount(1);
		expect.soft(await only.innerText(), "link reads #ui-render").toBe("#ui-render");
		expect.soft(await only.locator("code").count(), "monospace").toBe(1);
		const cmd = b.locator("code", { hasText: "run ui-render now" });
		await expect.soft(cmd, "the command stays code").toHaveCount(1);
		expect.soft(await cmd.locator("a").count(), "no link in the command").toBe(0);
		expect.soft(await b.locator("a[data-card='map-log']").count(), "no link to map-log anywhere (heading, fence, address)").toBe(0);
		expect.soft(await b.innerText(), "address text kept").toContain("https://example.com/page#map-log");
	} finally {
		s.cleanup();
	}
});
