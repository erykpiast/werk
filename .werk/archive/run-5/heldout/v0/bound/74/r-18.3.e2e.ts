import { expect, test } from "@playwright/test";
import { openCard, serveMap } from "./r-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await serveMap([
		{ id: "map-ghost", title: "Map ghost card", body: "The ghost card." },
		{ id: "host", title: "Host card", body: "see map-ghost.\n\nthe word what is plain English\n\nsee #what" },
	]);
	try {
		await openCard(page, s.url, "Host card");
		const link = page.getByRole("link", { name: "#map-ghost", exact: true });
		await expect(link).toBeVisible({ timeout: 5000 });
		expect(await link.evaluate((e) => /mono|courier/i.test(getComputedStyle(e).fontFamily) || !!e.querySelector("code") || e.tagName === "CODE")).toBe(true);
		const para = page.getByText("see #map-ghost.");
		await expect(para).toBeVisible();
		await expect(page.getByRole("link", { name: "what", exact: true })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "#what", exact: true })).toBeVisible();
		await link.click();
		await expect(page.getByText("The ghost card.")).toBeVisible({ timeout: 5000 });
		await expect(page.getByText("Map ghost card").first()).toBeVisible();
	} finally { s.stop(); }
});
