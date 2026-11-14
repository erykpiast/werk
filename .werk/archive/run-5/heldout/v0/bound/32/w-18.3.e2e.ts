import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./w-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await serveMap([
		{ id: "map-ghost", title: "Ghost target card" },
		{ id: "c1", title: "Reference card", body: "see map-ghost.\n\nthe word what is plain English\n\nsee #what" },
	]);
	try {
		await openCard(page, s.url, "Reference card");
		const ghost = page.getByRole("link", { name: "#map-ghost", exact: true });
		await expect(ghost).toHaveCount(1, { timeout: 3000 });
		expect(await ghost.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono|courier|consolas/i);
		await expect(page.getByText("see #map-ghost.", { exact: false }).first()).toBeVisible();
		expect(await ghost.evaluate((e) => e.parentElement?.textContent ?? "")).toContain("#map-ghost.");
		await expect(page.getByText("the word what is plain English")).toBeVisible();
		await expect(page.getByRole("link", { name: "what", exact: true })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#what", exact: true })).toHaveCount(1);
		await ghost.click();
		await expect(page.getByText("Ghost target card").first()).toBeVisible();
	} finally {
		s.stop();
	}
});
