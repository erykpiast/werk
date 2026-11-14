import { expect, test } from "@playwright/test";
import { card, openCard, serve, werk } from "./lib-g7.ts";

test("16.1 a card page shows its own body and its neighbours' titles", async ({ page }) => {
	const s = await serve();
	try {
		card(s.p, "platform", "Platform", "platform body");
		card(s.p, "queue", "Queue", "queue-body-marker", { parent: "platform" });
		card(s.p, "storage", "Storage", "storage own body", { parent: "platform" });
		const l = werk(s.p, ["link", "storage", "queue", "--type", "depends_on", "--why", "storage reads from the queue"]);
		expect(l.code, l.all).toBe(0);
		await openCard(page, s.url, "Storage");
		await expect(page.getByText("storage own body")).toBeVisible({ timeout: 5000 });
		await expect(page.getByText("Platform").first()).toBeVisible();
		await expect(page.getByText("Queue").first()).toBeVisible();
		await expect(page.getByText("storage reads from the queue")).toBeVisible();
		await expect(page.getByText("queue-body-marker")).toHaveCount(0);
	} finally {
		s.stop();
	}
});
