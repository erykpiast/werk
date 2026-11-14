import { expect, test } from "@playwright/test";
import { site } from "./bind-lib18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const s = await site([{ id: "legacy-importer" }, { id: "host", body: "see #legacy-importer and #new-idea" }]);
	try {
		if (s.werk("add", "new-idea", "--title", "A new idea").code !== 0) throw new Error("propose the ghost new-idea");
		await page.goto(s.cardUrl("host"));
		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toBeVisible();
		// The person removes the real card and discards the ghost.
		expect(s.werk("remove", "legacy-importer", "--actor", "you").code).toBe(0);
		expect(s.werk("discard", "new-idea").code).toBe(0);
		await page.goto(s.cardUrl("host"));
		await expect(page.getByText("#legacy-importer")).toBeVisible();
		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toHaveCount(0);
		await expect(page.getByText("#new-idea")).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toHaveCount(0);
		expect(s.werk("restore", "legacy-importer", "--actor", "you").code).toBe(0);
		await page.goto(s.cardUrl("host"));
		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
