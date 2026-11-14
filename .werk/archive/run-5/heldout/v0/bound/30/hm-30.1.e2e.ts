import { expect, test } from "@playwright/test";
import { boot, reply, type Site } from "./hm-lib.ts";

let site: Site;
test.afterEach(async () => {
	await site?.stop();
});

test("30.1 the slash menu lists the agent's commands and ignores a path", async ({ page }) => {
	site = await boot([reply("Hi.", ["compact", "context"])]);
	await page.goto(`${site.url}/p/${site.name}/`);
	const chat = page.getByLabel("Chat");
	const box = chat.getByLabel("Message");
	// open a conversation: one message, so the agent starts and its start event names the commands
	await box.fill("hi");
	await box.press("Enter");
	await expect(chat.getByText("Hi.")).toBeVisible();
	await box.pressSequentially("/co");
	const menu = chat.getByRole("listbox");
	await expect(menu).toBeVisible();
	await expect(chat.getByRole("option")).toHaveText(["/compact", "/context"]);
	// above the composer
	const mb = (await menu.boundingBox())!;
	const bb = (await box.boundingBox())!;
	expect(mb.y + mb.height).toBeLessThanOrEqual(bb.y + 1);
	await box.press("ArrowDown");
	await box.press("Enter");
	await expect(box).toHaveValue("/context ");
	const caret = await box.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]);
	expect(caret).toEqual([9, 9]);
	await expect(chat.getByRole("listbox")).toHaveCount(0);
	await box.fill("");
	await box.pressSequentially("see /src/app");
	await expect(chat.getByRole("listbox")).toHaveCount(0);
});
