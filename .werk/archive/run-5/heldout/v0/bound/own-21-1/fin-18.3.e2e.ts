import { expect, test } from "@playwright/test";
import { site } from "./fin-lib18.ts";

test("18.3 a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await site([
		{ id: "map-ghost", title: "Map ghost" },
		{ id: "host", title: "Host", body: "see map-ghost. The word what is plain English. And see #what" },
	]);
	try {
		await page.goto(s.cardUrl("host"));
		const link = page.getByRole("link", { name: "#map-ghost", exact: true });
		await expect.soft(link, "#map-ghost is a link").toBeVisible({ timeout: 3000 });
		expect.soft(await link.evaluate((e) => getComputedStyle(e).fontFamily + " " + e.tagName + " " + (e.querySelector("code") ? "code" : "")), "monospace").toMatch(/mono|code|courier/i);
		expect.soft(await link.evaluate((e) => e.parentElement?.textContent ?? ""), "full stop after the link is text").toContain("#map-ghost.");
		const links = await page.getByRole("link").allInnerTexts();
		expect.soft(links.filter((t) => t.trim() === "what"), "bare word what is not a link").toEqual([]);
		await expect.soft(page.getByRole("link", { name: "#what", exact: true }), "#what is a link").toBeVisible({ timeout: 1000 });
		await link.click({ timeout: 2000 }).catch(() => {});
		await expect.soft(page.getByText("Map ghost").first(), "the map opens map-ghost").toBeVisible({ timeout: 2000 });
		expect.soft(page.url(), "address of map-ghost").toContain("map-ghost");
	} finally {
		s.stop();
	}
});
