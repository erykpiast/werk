import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./q-lib18.ts";

const body = [
	"## About #map-log", "",
	"```", "map-log", "```", "",
	"A code span `ui-render` here.", "",
	"The command `run ui-render now` here.", "",
	"The address https://example.com/page#map-log here.",
].join("\n");

test("references inside headings, fences and URLs never link", async ({ page }) => {
	const s = await serveMap([
		{ id: "map-log", title: "Map log card", body: "The log." },
		{ id: "ui-render", title: "UI render card", body: "The renderer." },
		{ id: "host", title: "Host card", body },
	]);
	try {
		await openCard(page, s.url, "Host card");
		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("heading", { name: "About #map-log" })).toBeVisible();
		await expect(page.getByRole("link", { name: /map-log/ })).toHaveCount(0);
		await expect(page.locator("pre a")).toHaveCount(0);
		await expect(page.locator("code", { hasText: "run ui-render now" }).locator("a")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toHaveCount(1);
	} finally { s.stop(); }
});
