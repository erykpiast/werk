import { expect, test } from "@playwright/test";
import { openCard, serveProjects } from "./bb-F-e2e-lib.ts";

test("16.1 a card page shows its own body and its neighbours' titles", async ({ page }) => {
	const h = await serveProjects([
		{
			name: "alpha",
			cards: [],
			setup(w) {
				for (const a of [
					["add", "platform", "--title", "Platform"],
					["accept", "platform", "--actor", "you"],
					["add", "storage", "--title", "Storage", "--parent", "platform", "--body", "storage-body-text", "--no-basis"],
					["accept", "storage", "--actor", "you"],
					["add", "queue", "--title", "Queue", "--body", "queue-body-marker"],
					["accept", "queue", "--actor", "you"],
					["link", "storage", "queue", "--type", "depends_on", "--why", "needs queue"],
				]) {
					const r = w(...a);
					if (r.code !== 0) throw new Error(`${a.join(" ")}: ${r.out}`);
				}
			},
		},
	]);
	try {
		await openCard(page, h.base("alpha"), "Storage");
		await expect(page.getByText("storage-body-text")).toBeVisible({ timeout: 5000 });
		await expect(page.getByText("Platform").first()).toBeVisible();
		await expect(page.getByText("Queue").first()).toBeVisible();
		await expect(page.getByText(/waiting/i).first()).toBeVisible();
		await expect(page.getByText(/waiting on platform/i).first()).toBeVisible();
		expect(await page.content()).not.toContain("queue-body-marker");
		expect(await page.locator("body").innerText()).not.toContain("queue-body-marker");
	} finally {
		h.s.stop();
	}
});
