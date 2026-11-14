// 18.5: a removed card and a discarded ghost stop linking; a restore brings the link back.
import { expect, test } from "@playwright/test";
import { site } from "./hf-site.ts";

test("18.5 remove and restore", async ({ page }) => {
	const s = await site([
		{ id: "legacy-importer" },
		{ id: "new-idea", ghost: true },
		{ id: "host", body: "mentions `legacy-importer` and `new-idea`" },
	]);
	try {
		await page.goto(s.cardUrl("host"));
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("link", { name: "#new-idea" })).toBeVisible();
		expect(s.p.werk("remove", "legacy-importer").code).toBe(0);
		expect(s.p.werk("discard", "new-idea").code).toBe(0);
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toHaveCount(0, { timeout: 5000 });
		await expect(page.getByRole("link", { name: "#new-idea" })).toHaveCount(0);
		await expect(page.getByText("legacy-importer").first()).toBeVisible();
		expect(s.p.werk("restore", "legacy-importer").code).toBe(0);
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole("link", { name: "#new-idea" })).toHaveCount(0);
	} finally {
		s.stop();
	}
});
