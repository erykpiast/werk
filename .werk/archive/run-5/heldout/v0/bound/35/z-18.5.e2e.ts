import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./z-lib18.ts";
import { appendFileSync } from "node:fs";

// Remove, discard and restore are operations of other tickets; they are written to the log as events.
test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const s = await serveMap([
		{ id: "legacy-importer", title: "Legacy card" },
		{ id: "new-idea", title: "Idea card" },
		{ id: "c1", title: "Mention card", body: "uses #legacy-importer and #new-idea" },
	]);
	const ev = (e: object) => appendFileSync(s.log, JSON.stringify(e) + "\n");
	try {
		await openCard(page, s.url, "Mention card");
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea" })).toBeVisible();
		ev({ type: "removed", id: "legacy-importer" });
		ev({ type: "discarded", id: "new-idea" });
		await page.reload();
		await expect(page.getByText("#legacy-importer")).toBeVisible();
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#new-idea" })).toHaveCount(0);
		ev({ type: "restored", id: "legacy-importer" });
		await page.reload();
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea" })).toHaveCount(0);
	} finally { s.stop(); }
});
