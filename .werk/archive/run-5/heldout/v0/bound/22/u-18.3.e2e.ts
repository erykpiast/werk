import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("18.3 a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await site(["proj"]);
	try {
		s.card("proj", "map-ghost", { title: "Map ghost card" });
		s.card("proj", "host", { title: "Host", body: "see map-ghost. The word what is plain English.\n\nAnd see #what" });
		await page.goto(`${s.url}/p/proj/map/host`);
		const body = page.locator(".body");
		await expect(body).toBeVisible();
		const ghost = body.locator("a[data-card='map-ghost']");
		await expect.soft(ghost, "a link to map-ghost").toHaveCount(1);
		expect.soft(await ghost.innerText(), "link text is #map-ghost").toBe("#map-ghost");
		expect.soft(await ghost.locator("code").count(), "link is monospace").toBe(1);
		expect.soft(await body.innerText(), "the full stop after the link is plain text").toContain("#map-ghost.");
		expect.soft(await body.locator("a[data-card='what']").count(), "exactly one link to what (the #what one)").toBe(1);
		expect.soft(await body.locator("p").first().locator("a[data-card='what']").count(), "bare word what is not a link").toBe(0);
		const hashWhat = body.locator("a[data-card='what']");
		expect.soft(await hashWhat.innerText(), "#what text").toBe("#what");
		expect.soft(await hashWhat.locator("code").count(), "#what is monospace").toBe(1);
		await ghost.click();
		await expect.soft(page, "the map opens map-ghost").toHaveURL(`${s.url}/p/proj/map/map-ghost`);
		await expect.soft(page.getByRole("heading", { name: "Map ghost card" })).toBeVisible();
	} finally {
		s.cleanup();
	}
});
