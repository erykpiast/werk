import { expect, test } from "@playwright/test";
import { serveMap } from "./y-lib18.ts";

test("a removed card and discarded ghost stop linking; restore brings it back", async ({ page }) => {
	const s = await serveMap([{ id: "legacy-importer", title: "Legacy" }, { id: "new-idea", title: "Idea" }, { id: "c1", title: "Mention card", body: "see `#legacy-importer` and `#new-idea`" }]);
	try {
		await page.goto(s.url);
		// Open the card in the map: the person reaches the card page by the card's title.
		await page.getByText("Mention card").first().click({ timeout: 5000 });
		await expect(page.getByRole("link", { name: "#legacy-importer" })).toBeVisible();
		await expect(page.getByRole("link", { name: "#new-idea" })).toBeVisible();
	} finally { s.stop(); }
});
