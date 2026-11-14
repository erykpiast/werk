import { expect, test } from "@playwright/test";
import { newHome, Proj, serve } from "./lib-F.ts";

test("a card page shows its own body and its neighbours' titles", async ({ page }) => {
	const p = new Proj(newHome());
	p.card({ id: "platform", title: "Platform", body: "platform body" });
	p.must("add", "queue", "--title", "Queue", "--body", "queue-body-marker", "--no-basis", "--unchallenged");
	p.must("accept", "queue", "--actor", "you");
	p.must("edit", "queue", "--who", "you", "--unchallenged", "ok");
	p.must("kill", "queue", "--form", "revisit");
	p.must("rederive", "queue", "--status", "decided");
	p.card({ id: "storage", title: "Storage", body: "storage-own-body", parent: "platform" });
	p.must("link", "storage", "queue", "--type", "depends_on", "--why", "storage needs the queue");
	// The reopen of the decided Queue puts a stale mark with a reason on Storage.
	p.must("reopen", "queue", "--reason", "invalidated", "--why", "the-reopen-reason");
	const s = await serve(p);
	try {
		await page.goto(p.cardUrl(s.url, "storage"));
		await expect(page.getByText("storage-own-body")).toBeVisible();
		await expect(page.getByText("Platform").first()).toBeVisible();
		await expect(page.getByText("Queue").first()).toBeVisible();
		await expect(page.getByText(/stale/i).first()).toBeVisible();
		await expect(page.getByText("the-reopen-reason").first()).toBeVisible();
		await expect(page.getByText("queue-body-marker")).toHaveCount(0);
		expect(await page.content()).not.toContain("queue-body-marker");
	} finally {
		await s.stop();
	}
});
