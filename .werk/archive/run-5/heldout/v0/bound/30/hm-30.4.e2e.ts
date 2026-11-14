import { expect, test } from "@playwright/test";
import { boot, paste, reply, type Site } from "./hm-lib.ts";

let site: Site;
test.afterEach(async () => {
	await site?.stop();
});

test("30.4 a text file renamed as PNG is refused on its chip", async ({ page }) => {
	site = await boot([reply("Seen.")]);
	await page.goto(`${site.url}/p/${site.name}/`);
	const chat = page.getByLabel("Chat");
	const box = chat.getByLabel("Message");
	await paste(page, "shot.png", "just plain words");
	const chip = chat.locator("[data-chip]");
	await expect(chip).toHaveCount(1);
	await expect(chip).toHaveAttribute("data-status", "refused");
	const reason = (await chip.textContent()) ?? "";
	expect(reason, reason).toMatch(/not (a |an )?(PNG|image|accepted)/i);
	await box.press("Enter");
	await expect(chat.getByText("Seen.")).toBeVisible();
	const text = String(site.messages()[0]?.message);
	expect(text).not.toMatch(/is an image at|attachments/);
});
