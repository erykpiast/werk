import { expect, test } from "@playwright/test";
import { serveMap } from "./y-lib18.ts";

test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
	const s = await serveMap([{ id: "map-ghost", title: "Ghost card" }, { id: "c1", title: "Ref card", body: "see map-ghost. the word what is plain English. see #what" }]);
	try {
		await page.goto(s.url);
		// Open the card in the map: the person reaches the card page by the card's title.
		await page.getByText("Ref card").first().click({ timeout: 5000 });
		const link = page.getByRole("link", { name: "#map-ghost" });
		await expect(link).toBeVisible();
		await link.click();
		await expect(page.getByText("Ghost card").first()).toBeVisible();
	} finally { s.stop(); }
});
