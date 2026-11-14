import { expect, test } from "@playwright/test";
import { addCards, decide, need, site } from "./gk-lib.ts";

test("16.1 a card page shows its own body and its neighbours' titles", async ({ page }) => {
	const s = await site(["proj"], ({ proj }) => {
		const p = proj!;
		addCards(p, [
			{ id: "platform", title: "Platform", extra: ["--who", "me"] },
			{ id: "queue", title: "Queue", body: "queue-body-marker lives here", extra: ["--who", "me"] },
			{ id: "storage", title: "Storage", parent: "platform", body: "storage-own-body text", extra: ["--who", "me"] },
		]);
		need(p.werk("link", "storage", "queue", "--type", "depends_on", "--why", "storage reads from the queue", "--actor", "you").code === 0, "link");
		decide(p, "platform");
		decide(p, "queue");
		decide(p, "storage");
		// a mark on Storage with its reason: the queue is reopened as invalidated
		const r = p.werk("reopen", "queue", "--reason", "invalidated", "--why", "The queue was dropped.");
		need(r.code === 0, `reopen: ${r.out}`);
	});
	try {
		await page.goto(s.cardUrl("proj", "storage"));
		await expect.soft(page.getByText("storage-own-body text"), "the body of Storage").toBeVisible();
		await expect.soft(page.locator("main nav a", { hasText: "Platform" }), "Platform in the breadcrumb/neighbours").toBeVisible();
		await expect.soft(page.locator('[data-links="Refines"] .row-title, [data-links="Refines"]').getByText("Platform").first(), "Platform in a neighbour list").toBeVisible();
		await expect.soft(page.locator('[data-links="Depends on"] .row-title'), "Queue in the Depends on list").toHaveText("Queue");
		await expect.soft(page.locator("span.reason", { hasText: "storage reads from the queue" }), "the reason on the dependency link").toBeVisible();
		await expect.soft(page.locator('section[aria-label="Marks"]'), "the marks with their reasons").toContainText("The queue was dropped.");
		expect.soft(await page.locator("body").innerText(), "queue body absent").not.toContain("queue-body-marker");
	} finally {
		s.stop();
	}
});
