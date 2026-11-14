import { expect, test } from "@playwright/test";
import { site } from "./bind-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await site([
		{ id: "map-ghost", title: "Ghost cards" },
		{ id: "host", body: "see map-ghost.\n\nthe word what is plain English\n\nsee #what" },
	]);
	try {
		await page.goto(s.cardUrl("host"));
		const ghost = page.getByRole("link", { name: "#map-ghost", exact: true });
		await expect(ghost).toBeVisible();
		expect(await ghost.evaluate((e) => getComputedStyle(e.querySelector("code") ?? e).fontFamily)).toMatch(/mono/i);
		await expect(page.getByText("see #map-ghost.")).toBeVisible();
		await expect(ghost).toHaveText("#map-ghost");
		const plain = page.getByText("the word what is plain English");
		await expect(plain).toBeVisible();
		await expect(plain.getByRole("link")).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#what", exact: true })).toBeVisible();
		await ghost.click();
		await expect(page.getByText("Ghost cards").first()).toBeVisible();
		expect(page.url()).toContain("map-ghost");
	} finally {
		s.stop();
	}
});
