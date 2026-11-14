import { expect, test } from "@playwright/test";
import { openCard, served } from "./bw-lib18.ts";

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const body = [
		"## About #map-log",
		"```\nmap-log\n```",
		"`ui-render`",
		"`run ui-render now`",
		"https://example.com/page#map-log",
	].join("\n\n");
	const cards = [
		{ id: "map-log", title: "Map log" },
		{ id: "ui-render", title: "UI render" },
		{ id: "holder", title: "Holder card", body },
	];
	const { p, s } = await served(cards);
	try {
		await openCard(page, p, s, cards[2] as { id: string; title: string });
		const heading = page.getByRole("heading", { name: /About #map-log/ });
		await expect(heading).toBeVisible({ timeout: 5000 });
		await expect(heading.locator("a")).toHaveCount(0);
		await expect(page.locator("pre a")).toHaveCount(0);
		await expect(page.locator("a", { has: page.locator("code", { hasText: /^#ui-render$/ }) }).or(page.locator("a > code, code > a").filter({ hasText: /^#ui-render$/ })).first()).toBeVisible();
		const command = page.locator("code", { hasText: "run ui-render now" }).first();
		await expect(command).toBeVisible();
		await expect(command.locator("a")).toHaveCount(0);
		await expect(page.locator("a", { has: command })).toHaveCount(0);
		const address = page.locator("a[href^='https://example.com/page']");
		for (const a of await address.all()) await expect(a).toHaveText("https://example.com/page#map-log");
		await expect(page.locator("a", { hasText: /^#map-log$/ })).toHaveCount(0);
	} finally {
		await s.stop();
	}
});
