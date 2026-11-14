import { expect, test } from "@playwright/test";
import { need, site } from "./u-lib.ts";

test("16.1 a card page shows its own body and its neighbours' titles", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "platform", { title: "Platform" });
		s.card("proj", "queue", { title: "Queue", body: "queue-body-marker lives here" });
		need(s.werk("proj", "edit", "queue", "--who", "me", "--unchallenged", "no option was weighed").code === 0, "setup: edit queue");
		s.card("proj", "storage", { title: "Storage", parent: "platform", body: "storage-own-body text" });
		const w = (...a: string[]) => {
			const r = s.werk("proj", ...a);
			need(r.code === 0, `setup werk ${a.join(" ")}: ${r.all}`);
		};
		// Queue is decided, Storage depends on it, then Queue is reopened: Storage carries a stale mark with a reason.
		w("kill", "queue", "--form", "revisit");
		w("status", "queue", "decided");
		w("link", "storage", "queue", "--type", "depends_on", "--why", "storage reads from the queue");
		w("reopen", "queue", "--reason", "invalidated", "--why", "the queue design changed");
		await page.goto(`${s.url}/p/proj/map/storage`);
		await expect.soft(page.getByText("storage-own-body text"), "the body of Storage").toBeVisible();
		await expect.soft(page.getByText("Platform").first(), "Platform title in the neighbours").toBeVisible({ timeout: 2000 });
		await expect.soft(page.getByText("Queue").first(), "Queue title in the neighbours").toBeVisible({ timeout: 2000 });
		const text = await page.locator("body").innerText();
		expect.soft(/stale/i.test(text), "a mark is shown").toBe(true);
		expect.soft(/the queue design changed|storage reads from the queue/.test(text), "a mark shows its reason").toBe(true);
		expect.soft(text, "no neighbour body on the page").not.toContain("queue-body-marker");
	} finally {
		s.cleanup();
	}
});
