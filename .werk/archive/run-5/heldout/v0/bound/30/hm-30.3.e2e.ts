import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "@playwright/test";
import { boot, PNG_BYTES, paste, reply, type Site } from "./hm-lib.ts";

let site: Site;
test.afterEach(async () => {
	await site?.stop();
});

test("30.3 a pasted screenshot uploads and the agent receives its path", async ({ page }) => {
	site = await boot([reply("Seen.")]);
	// the upload answers after a short delay, so the spinner can be seen
	await page.route("**/chat/image", async (route) => {
		await new Promise((r) => setTimeout(r, 700));
		await route.continue();
	});
	await page.goto(`${site.url}/p/${site.name}/`);
	const chat = page.getByLabel("Chat");
	const box = chat.getByLabel("Message");
	await paste(page, "shot.png", PNG_BYTES);
	await expect(box).toHaveValue("[Image #1]");
	const chip = chat.locator("[data-chip]");
	await expect(chip).toHaveCount(1);
	await expect(chip.getByRole("status", { name: "Uploading" })).toBeVisible();
	await expect(chat.locator("[data-chip][data-status=done]")).toHaveCount(1);
	await box.pressSequentially(" Look at this bug");
	await box.press("Enter");
	await expect(chat.getByText("Seen.")).toBeVisible();
	await expect(chat.getByAltText("[Image #1]")).toBeVisible();
	await expect(chat.getByText("[Image #1]", { exact: true }).first()).toBeVisible();
	const first = site.messages()[0];
	const text = String(first?.message);
	const m = text.match(/\[Image #1\] is an image at (\S+?\.png)\. Open it/);
	expect(m, text).not.toBeNull();
	const path = m![1] as string;
	expect(realpathSync(dirname(path))).toBe(realpathSync(join(dirname(site.mapLog), "attachments")));
});
