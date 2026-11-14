import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("18.5 a removed card and a discarded ghost stop linking; a restore brings the link back", async ({ page }) => {
	const s = await site({
		proj: [
			{ id: "legacy-importer", title: "Legacy importer" },
			{ id: "new-idea", title: "New idea", ghost: true },
			{ id: "host", title: "Host", body: "uses `#legacy-importer` and #new-idea here" },
		],
	});
	try {
		const link = (id: string) => page.getByRole("link", { name: `#${id}`, exact: true });
		await page.goto(s.cardUrl("proj", "host"));
		await expect.soft(link("legacy-importer"), "legacy-importer shows as a link").toBeVisible({ timeout: 3000 });
		await expect.soft(link("new-idea"), "new-idea shows as a link").toBeVisible({ timeout: 1000 });
		const rm = s.werk("proj", "remove", "legacy-importer", "--actor", "you");
		const dis = s.werk("proj", "discard", "new-idea", "--actor", "you");
		expect(rm.code, rm.out).toBe(0);
		expect(dis.code, dis.out).toBe(0);
		await expect.soft(link("legacy-importer"), "the removed card has no link").toHaveCount(0, { timeout: 3000 });
		await expect.soft(link("new-idea"), "the discarded ghost has no link").toHaveCount(0, { timeout: 1000 });
		await expect.soft(page.locator("body"), "the removed mention stays as text").toContainText("legacy-importer");
		const rs = s.werk("proj", "restore", "legacy-importer", "--actor", "you");
		expect(rs.code, rs.out).toBe(0);
		await expect.soft(link("legacy-importer"), "the restored card links again").toBeVisible({ timeout: 3000 });
		await expect.soft(link("new-idea"), "the ghost stays plain text").toHaveCount(0, { timeout: 1000 });
	} finally {
		await s.stop();
	}
});
