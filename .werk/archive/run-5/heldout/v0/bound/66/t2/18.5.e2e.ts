import { expect, test } from "@playwright/test";
import { site } from "./lib-F18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const t = await site([{ id: "legacy-importer" }, { id: "host", title: "Host", body: "see #legacy-importer and #new-idea" }]);
	try {
		t.p.must("add", "new-idea", "--title", "A new idea");
		await page.goto(t.url("host"));
		const legacy = page.getByRole("link", { name: "#legacy-importer", exact: true });
		const idea = page.getByRole("link", { name: "#new-idea", exact: true });
		await expect(legacy).toBeVisible();
		await expect(idea).toBeVisible();
		t.p.must("remove", "legacy-importer", "--actor", "you");
		t.p.must("discard", "new-idea");
		await expect(legacy).toHaveCount(0);
		await expect(idea).toHaveCount(0);
		await expect(page.getByText("#legacy-importer").first()).toBeVisible();
		await expect(page.getByText("#new-idea").first()).toBeVisible();
		t.p.must("restore", "legacy-importer", "--actor", "you");
		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toHaveCount(0);
		await expect(page.getByText("#new-idea").first()).toBeVisible();
	} finally {
		await t.s.stop();
	}
});
