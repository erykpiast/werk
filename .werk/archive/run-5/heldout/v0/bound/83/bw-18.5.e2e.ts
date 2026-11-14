import { expect, test } from "@playwright/test";
import { ok } from "./bw-lib.ts";
import { openCard, served } from "./bw-lib18.ts";

test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
	const cards = [
		{ id: "legacy-importer", title: "Legacy importer" },
		{ id: "reader", title: "Reader card", body: "old #legacy-importer and new #new-idea" },
	];
	const { p, s } = await served(cards);
	try {
		ok(p, "add", "new-idea", "--title", "New idea");
		const link = (id: string) => page.locator("a", { hasText: new RegExp(`^#${id}$`) }).or(page.locator("a", { has: page.locator("code", { hasText: new RegExp(`^#${id}$`) }) }));
		await openCard(page, p, s, cards[1] as { id: string; title: string });
		await expect(link("legacy-importer").first()).toBeVisible({ timeout: 5000 });
		await expect(link("new-idea").first()).toBeVisible();
		// The person removes the real card and discards the ghost.
		const removed = p.werk("remove", "legacy-importer", "--actor", "you");
		expect(removed.code, `remove a card: ${removed.err.split("\n")[0]}`).toBe(0);
		expect(p.werk("discard", "new-idea").code).toBe(0);
		await openCard(page, p, s, cards[1] as { id: string; title: string });
		await expect(page.locator("body")).toContainText("#legacy-importer");
		await expect(link("legacy-importer")).toHaveCount(0);
		await expect(page.locator("body")).toContainText("#new-idea");
		await expect(link("new-idea")).toHaveCount(0);
		const restored = p.werk("restore", "legacy-importer", "--actor", "you");
		expect(restored.code, `restore a card: ${restored.err.split("\n")[0]}`).toBe(0);
		await openCard(page, p, s, cards[1] as { id: string; title: string });
		await expect(link("legacy-importer").first()).toBeVisible();
		await expect(link("new-idea")).toHaveCount(0);
	} finally {
		await s.stop();
	}
});
