import { expect, test } from "@playwright/test";
import { openCard, serveProjects } from "./bb-F-e2e-lib.ts";

test("18.5 a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const body = "mentions #legacy-importer and #new-idea";
	const h = await serveProjects([
		{
			name: "alpha",
			cards: [
				{ id: "legacy-importer", title: "Legacy importer" },
				{ id: "new-idea", title: "New idea", ghost: true },
				{ id: "host", title: "Host card", body },
			],
		},
	]);
	try {
		await openCard(page, h.base("alpha"), "Host card");
		const link = (id: string) => page.locator("a code", { hasText: new RegExp(`^#${id}$`) });
		await expect(link("legacy-importer")).toBeVisible({ timeout: 5000 });
		await expect(link("new-idea")).toBeVisible();
		expect(h.werk("alpha", "remove", "legacy-importer").code).toBe(0);
		expect(h.werk("alpha", "discard", "new-idea").code).toBe(0);
		await expect(link("legacy-importer")).toHaveCount(0, { timeout: 5000 });
		await expect(link("new-idea")).toHaveCount(0);
		await expect(page.getByText("#legacy-importer")).toBeVisible();
		await expect(page.getByText("#new-idea")).toBeVisible();
		expect(h.werk("alpha", "restore", "legacy-importer").code).toBe(0);
		await expect(link("legacy-importer")).toBeVisible({ timeout: 5000 });
		await expect(link("new-idea")).toHaveCount(0);
		await expect(page.getByText("#new-idea")).toBeVisible();
	} finally {
		h.s.stop();
	}
});
