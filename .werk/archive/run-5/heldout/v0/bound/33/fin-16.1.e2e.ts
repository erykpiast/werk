import { expect, test } from "@playwright/test";
import { site } from "./fin-lib18.ts";

test("16.1 a card page shows its body and its neighbours' titles", async ({ page }) => {
	const s = await site([
		{ id: "platform", title: "Platform" },
		{ id: "queue", title: "Queue", body: "queue-body-marker lives here" },
		{ id: "storage", title: "Storage", parent: "platform", body: "storage-own-body text" },
	]);
	try {
		const l = s.werk("link", "storage", "queue", "--type", "depends_on", "--why", "storage reads from the queue", "--actor", "you");
		expect(l.code, l.out).toBe(0);
		const resp = await page.goto(s.cardUrl("storage"));
		expect.soft(resp?.status(), "the card page address answers 200").toBe(200);
		await expect.soft(page.getByText("storage-own-body text"), "the body of Storage is shown").toBeVisible({ timeout: 3000 });
		await expect.soft(page.getByText("Platform").first(), "Platform in the neighbour list").toBeVisible({ timeout: 1000 });
		await expect.soft(page.getByText("Queue").first(), "Queue in the neighbour list").toBeVisible({ timeout: 1000 });
		await expect.soft(page.getByText("storage reads from the queue"), "the reason of the dependency mark").toBeVisible({ timeout: 1000 });
		expect.soft(await page.locator("body").innerText(), "queue body must not appear").not.toContain("queue-body-marker");
		// protocol level: the read API of the card carries no neighbour body
		const api = await (await fetch(`${s.url}/p/proj/api/card/storage`)).text();
		expect.soft(api, "the card read holds no neighbour body").not.toContain("queue-body-marker");
	} finally {
		s.stop();
	}
});
