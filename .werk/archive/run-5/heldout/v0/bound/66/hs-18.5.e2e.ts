import { expect, test } from "@playwright/test";
import { site } from "./hs-lib18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	test.setTimeout(40000);
	const s = await site([
		{ id: "legacy-importer" },
		{ id: "new-idea", ghost: true },
		{ id: "host", body: "Mentions #legacy-importer and #new-idea here." },
	]);
	try {
		await page.goto(s.cardUrl("host"));
		const legacy = page.getByRole("link", { name: "#legacy-importer", exact: true });
		const idea = page.getByRole("link", { name: "#new-idea", exact: true });
		await expect(legacy, "the card page shows #legacy-importer as a link").toBeVisible({ timeout: 5000 });
		await expect(idea).toBeVisible();
		expect(s.werk("remove", "legacy-importer", "--actor", "you").code).toBe(0);
		expect(s.werk("discard", "new-idea").code).toBe(0);
		await expect(legacy).toHaveCount(0);
		await expect(idea).toHaveCount(0);
		await expect(page.getByText("#legacy-importer")).toBeVisible();
		await expect(page.getByText("#new-idea")).toBeVisible();
		expect(s.werk("restore", "legacy-importer").code).toBe(0);
		await expect(legacy).toBeVisible();
		await expect(idea).toHaveCount(0);
	} finally {
		s.stop();
	}
});
