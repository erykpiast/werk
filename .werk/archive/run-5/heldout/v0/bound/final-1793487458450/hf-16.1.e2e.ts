// 16.1: a card page shows its own body and its neighbours' titles, not the neighbours' bodies.
import { expect, test } from "@playwright/test";
import { site } from "./hf-site.ts";

test("16.1 card page", async ({ page }) => {
	const s = await site([
		{ id: "platform" },
		{ id: "queue", body: "queue-body-marker" },
		{ id: "storage", body: "storage body text", parent: "platform", depends: ["queue"] },
	]);
	try {
		await page.goto(s.cardUrl("storage"));
		await expect(page.getByText("storage body text")).toBeVisible({ timeout: 5000 });
		await expect(page.getByText("Title of platform")).toBeVisible();
		await expect(page.getByText("Title of queue")).toBeVisible();
		await expect(page.getByText("why queue")).toBeVisible();
		expect(await page.content()).not.toContain("queue-body-marker");
	} finally {
		s.stop();
	}
});
