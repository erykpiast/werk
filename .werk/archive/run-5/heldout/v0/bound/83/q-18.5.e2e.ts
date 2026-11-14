import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./q-lib18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const s = await serveMap([
		{ id: "legacy-importer", title: "Legacy importer card", body: "Imports." },
		{ id: "new-idea", title: "New idea card", body: "Idea.", ghost: true },
		{ id: "host", title: "Host card", body: "Mentions #legacy-importer and #new-idea here." },
	]);
	try {
		await openCard(page, s.url, "Host card");
		const legacy = page.getByRole("link", { name: "#legacy-importer", exact: true });
		const idea = page.getByRole("link", { name: "#new-idea", exact: true });
		await expect(legacy).toBeVisible({ timeout: 5000 });
		await expect(idea).toBeVisible();
		// The person removes a real card (v0/11, v0/21) and discards a ghost.
		const rm = s.werk(["remove", "legacy-importer", "--actor", "you"]);
		expect(rm.code, "remove: " + rm.out).toBe(0);
		const dc = s.werk(["discard", "new-idea", "--actor", "you"]);
		expect(dc.code, "discard: " + dc.out).toBe(0);
		await expect(legacy).toHaveCount(0);
		await expect(idea).toHaveCount(0);
		await expect(page.getByText("#legacy-importer")).toBeVisible();
		await expect(page.getByText("#new-idea")).toBeVisible();
		const rs = s.werk(["restore", "legacy-importer", "--actor", "you"]);
		expect(rs.code, "restore: " + rs.out).toBe(0);
		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toHaveCount(0);
	} finally { s.stop(); }
});
