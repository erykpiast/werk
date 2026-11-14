import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("16.1 a card page shows its own body and its neighbours' titles", async ({ page }) => {
	const s = await site({
		proj: [
			{ id: "platform", title: "Platform" },
			{ id: "queue", title: "Queue", body: "queue-body-marker lives here" },
			{ id: "storage", title: "Storage", parent: "platform", body: "storage-own-body text" },
		],
	});
	try {
		const l = s.werk("proj", "link", "storage", "queue", "--type", "depends_on", "--why", "storage reads from the queue", "--actor", "you");
		expect(l.code, l.out).toBe(0);
		// A mark with a reason: queue is decided, then reopened; storage gets a stale mark.
		for (const a of [["edit", "queue", "--who", "me"], ["kill", "queue", "--form", "revisit"], ["status", "queue", "decided"]]) expect(s.werk("proj", ...a).code).toBe(0);
		const r = s.werk("proj", "reopen", "queue", "--reason", "invalidated", "--why", "queue was wrong");
		expect(r.code, r.out).toBe(0);
		await page.goto(s.cardUrl("proj", "storage"));
		await expect.soft(page.getByText("storage-own-body text"), "the body of Storage is shown").toBeVisible({ timeout: 3000 });
		await expect.soft(page.getByText("Platform").first(), "Platform in the neighbour lists").toBeVisible({ timeout: 1000 });
		await expect.soft(page.getByText("Queue").first(), "Queue in the neighbour lists").toBeVisible({ timeout: 1000 });
		await expect.soft(page.getByText("queue was wrong").first(), "the reason of the mark is shown").toBeVisible({ timeout: 1000 });
		expect.soft(await page.locator("body").innerText(), "the neighbour body is not on the page").not.toContain("queue-body-marker");
	} finally {
		await s.stop();
	}
});
