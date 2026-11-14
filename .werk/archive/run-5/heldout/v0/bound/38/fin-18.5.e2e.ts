import { expect, test } from "@playwright/test";
import { site } from "./fin-lib18.ts";

test("18.5 a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const s = await site([
		{ id: "legacy-importer", title: "Legacy importer" },
		{ id: "new-idea", title: "New idea", ghost: true },
		{ id: "host", body: "see `legacy-importer` and #legacy-importer and #new-idea" },
	]);
	try {
		await page.goto(s.cardUrl("host"));
		await expect.soft(page.getByRole("link", { name: "#legacy-importer", exact: true }).first(), "legacy link shows").toBeVisible({ timeout: 3000 });
		await expect.soft(page.getByRole("link", { name: "#new-idea", exact: true }), "ghost link shows").toBeVisible({ timeout: 1000 });
		const r = s.werk("remove", "legacy-importer", "--actor", "you");
		expect(r.code, r.out).toBe(0);
		const d = s.werk("discard", "new-idea", "--actor", "you");
		expect(d.code, d.out).toBe(0);
		await page.goto(s.cardUrl("host"));
		await expect.soft(page.getByText("#legacy-importer").first(), "legacy text").toBeVisible({ timeout: 3000 });
		await expect.soft(page.getByRole("link", { name: "#legacy-importer", exact: true }), "no legacy link").toHaveCount(0);
		await expect.soft(page.getByText("#new-idea"), "ghost text").toBeVisible({ timeout: 1000 });
		await expect.soft(page.getByRole("link", { name: "#new-idea", exact: true }), "no ghost link").toHaveCount(0);
		const t = s.werk("restore", "legacy-importer", "--actor", "you");
		expect(t.code, t.out).toBe(0);
		await page.goto(s.cardUrl("host"));
		await expect.soft(page.getByRole("link", { name: "#legacy-importer", exact: true }).first(), "legacy link back").toBeVisible({ timeout: 3000 });
		await expect.soft(page.getByRole("link", { name: "#new-idea", exact: true }), "ghost still no link").toHaveCount(0);
	} finally {
		s.stop();
	}
});
